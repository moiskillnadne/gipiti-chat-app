import type { GatewayModelShortId } from "@/lib/ai/gateway-model-ids";
import { extractMemory } from "@/server/modules/memory/extract-memory";
import { MemoryExtractionError } from "@/server/modules/memory/extraction-error";
import {
  selectTranscript,
  type Transcript,
  type TranscriptMessage,
} from "@/server/modules/memory/select-transcript";
import { FatalGatewayError, findFatalStatus } from "./gateway-errors";
import type { CaseResult } from "./scoring";
import type { EvalCase } from "./types";

const DEFAULT_START = "2026-12-21T12:00";
const MINUTE_MS = 60_000;

export type PassUsage = {
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
};

export type CaseRun = CaseResult & {
  /** Absent when no model was called. */
  usage?: PassUsage;
  rejectedReasons: string[];
};

/** A case's messages as they would be stored. */
export const toStoredMessages = (evalCase: EvalCase): TranscriptMessage[] => {
  let time = Date.parse(`${DEFAULT_START}+03:00`);
  return evalCase.messages.map((message, index) => {
    time = message.at ? Date.parse(`${message.at}+03:00`) : time + MINUTE_MS;
    const parts: Record<string, string>[] = (message.files ?? []).map(
      (filename) => ({ type: "file", filename })
    );
    if (message.toolOutput) {
      parts.push({ type: "tool-webSearch", output: message.toolOutput });
    }
    parts.push({ type: "text", text: message.text });

    return {
      id: `${evalCase.id}-${String(index).padStart(3, "0")}`,
      role: message.role,
      parts,
      createdAt: new Date(time),
    };
  });
};

export const toTranscript = (evalCase: EvalCase): Transcript => {
  const messages = toStoredMessages(evalCase);
  const lastProcessed = messages[(evalCase.processedMessages ?? 0) - 1];
  return selectTranscript({
    messages,
    processedThrough: lastProcessed?.createdAt ?? null,
    readFrom: null,
  });
};

/** One pass over a case, as the background job would make it. */
export const runCase = async (
  evalCase: EvalCase,
  modelId: GatewayModelShortId,
  abortSignal: AbortSignal
): Promise<CaseRun> => {
  const transcript = toTranscript(evalCase);
  if (!transcript.hasEnoughUserText) {
    return { evalCase, accepted: [], rejectedReasons: [] };
  }

  try {
    const result = await extractMemory({
      ...(evalCase.scope === "account"
        ? { scope: evalCase.scope }
        : {
            scope: "project" as const,
            projectName: evalCase.projectName,
            projectInstructions: evalCase.projectInstructions ?? null,
          }),
      facts: evalCase.facts ?? [],
      lines: transcript.lines,
      modelId,
      abortSignal,
    });
    return {
      evalCase,
      accepted: result.accepted,
      rejectedReasons: result.rejected.map(({ reason }) => reason),
      usage: { ...result.usage, costUsd: result.costUsd },
    };
  } catch (error) {
    const status = findFatalStatus(error);
    if (status !== null) {
      throw new FatalGatewayError(status, error);
    }
    const spent =
      error instanceof MemoryExtractionError && error.usage
        ? { ...error.usage, costUsd: error.costUsd }
        : undefined;
    return {
      evalCase,
      accepted: [],
      rejectedReasons: [],
      usage: spent,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** Runs `task` over the items, `limit` at a time, keeping their order. */
export const mapWithLimit = async <Item, Result>(
  items: readonly Item[],
  limit: number,
  task: (item: Item) => Promise<Result>
): Promise<Result[]> => {
  const results = new Array<Result>(items.length);
  let next = 0;
  const work = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index] as Item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, work)
  );
  return results;
};
