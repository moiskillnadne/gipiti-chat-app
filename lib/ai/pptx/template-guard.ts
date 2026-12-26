/**
 * What keeps template work from holding others up: one build at a time for a
 * user, one shared time for a turn, and no second try of a file that failed by
 * its own fault.
 */

import "server-only";

import { DocumentParseError } from "@/server/modules/document-parser/parse-in-worker";
import { createDocumentTextCache } from "../document-text-cache";
import { TemplateTimeError } from "./template-errors";

/** For all the template work of a turn: downloads, waiting and building. */
export const TEMPLATE_BUDGET_MS = 30_000;

/** Failures that say nothing about the file. */
const PASSING_REASONS: ReadonlySet<string> = new Set([
  "aborted",
  "memory",
  "exit",
  "worker",
  "ParserLoadError",
  // The deck's own images may be what made it too large.
  "OutputTooLargeError",
  // Which parts a job parses depends on the deck.
  "DeckTooComplexError",
]);

/** By URL, for ten minutes: see `createDocumentTextCache`. */
export const templateFailures = createDocumentTextCache();

export const rememberFailedTemplate = (url: string, error: unknown): void => {
  if (
    error instanceof DocumentParseError &&
    !PASSING_REASONS.has(error.reason)
  ) {
    templateFailures.rememberUnreadable(url);
  }
};

export const isFailedTemplate = (url: string): boolean =>
  templateFailures.get(url)?.kind === "unreadable";

type Budgeted = <Result>(
  task: (signal: AbortSignal) => Promise<Result>,
  abortSignal?: AbortSignal
) => Promise<Result>;

/** Time that tasks use up between them; past it they are refused. */
export const createTemplateBudget = (
  totalMs: number = TEMPLATE_BUDGET_MS
): Budgeted => {
  let leftMs = totalMs;
  return async (task, abortSignal) => {
    if (leftMs <= 0) {
      throw new TemplateTimeError();
    }
    const deadline = AbortSignal.timeout(leftMs);
    const startedAt = Date.now();
    try {
      return await task(
        abortSignal ? AbortSignal.any([deadline, abortSignal]) : deadline
      );
    } catch (error) {
      if (deadline.aborted && !abortSignal?.aborted) {
        throw new TemplateTimeError();
      }
      throw error;
    } finally {
      leftMs -= Date.now() - startedAt;
    }
  };
};

const userQueues = new Map<string, Promise<unknown>>();

/** For the queue alone: the caller of a task gets its failure. */
const ignore = (): void => {
  // Nothing to do here.
};

/** How many users have work queued or running. */
export const countQueuedUsers = (): number => userQueues.size;

/** Runs a user's tasks one after another on this instance. */
export const runForUser = <Result>(
  userId: string,
  task: () => Promise<Result>
): Promise<Result> => {
  const result = (userQueues.get(userId) ?? Promise.resolve()).then(task);
  const tail: Promise<void> = result.then(ignore, ignore);
  userQueues.set(userId, tail);
  tail.then(() => {
    if (userQueues.get(userId) === tail) {
      userQueues.delete(userId);
    }
  });
  return result;
};
