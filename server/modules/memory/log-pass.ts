import type { ApplyStatus } from "@/server/modules/memory/apply-operations";
import { PASS_START_DEADLINE_MS } from "@/server/modules/memory/memory-config";
import type { AcceptedOperation } from "@/server/modules/memory/validate-operations";

export type PassOutcome =
  | ApplyStatus
  /** Too little new text: only the mark moved, no model was called. */
  | "skipped"
  | "limited"
  | "limiter_unavailable"
  | "deadline"
  | "model_failed"
  | "failed";

/**
 * Everything a pass may say about itself. Ids, counts and codes only: never
 * the text of a fact, a quote, a message, a title or an error object, which
 * may carry any of them.
 */
export type PassReport = {
  scope: "project" | "account";
  memoryId: string;
  chatId: string | null;
  outcome: PassOutcome;
  /** Typed characters of the new user messages the pass read. */
  newUserChars?: number;
  /** Stored facts the model was, or would have been, shown. */
  shownFacts?: number;
  added?: number;
  updated?: number;
  removed?: number;
  /** Deleted by code because their source message was lost. */
  removedLostSource?: number;
  rejected?: Record<string, number>;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number | null;
  errorName?: string;
  errorCode?: string;
  finishReason?: string;
  durationMs: number;
};

export const countOperations = (
  operations: readonly AcceptedOperation[]
): Pick<PassReport, "added" | "updated" | "removed"> => ({
  added: operations.filter(({ op }) => op === "add").length,
  updated: operations.filter(({ op }) => op === "update").length,
  removed: operations.filter(({ op }) => op === "remove").length,
});

export const countReasons = (
  rejected: readonly { reason: string }[]
): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const { reason } of rejected) {
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  return counts;
};

/** The name and SQLSTATE of an error: nothing of its message. */
export const describeError = (
  error: unknown
): Pick<PassReport, "errorName" | "errorCode"> => {
  const code = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return {
    errorName: error instanceof Error ? error.name : "unknown",
    ...(typeof code === "string" && { errorCode: code }),
  };
};

export const logPass = (report: PassReport): void => {
  const isFailure =
    report.outcome === "failed" || report.outcome === "model_failed";
  const log = isFailure ? console.warn : console.info;
  log("[memory] pass", JSON.stringify(report));
};

export type RunReport = {
  claimed: number;
  /** Given back unstarted after the deadline. */
  released: number;
  /** The claim hit its limit: more may be waiting. */
  isFull: boolean;
  durationMs: number;
};

/** A warning means the queue may be falling behind. */
export const logRun = (report: RunReport): void => {
  // One memory with many due chats stops mid-way at the deadline.
  const isBehind =
    report.isFull ||
    report.released > 0 ||
    report.durationMs >= PASS_START_DEADLINE_MS;
  const log = isBehind ? console.warn : console.info;
  log("[memory] run", JSON.stringify(report));
};
