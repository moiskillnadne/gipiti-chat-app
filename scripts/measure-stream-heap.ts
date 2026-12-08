/**
 * Measures heap use of one long mocked answer going through the same AI SDK calls the chat
 * handler uses: `streamText` with tools and callbacks, `consumeStream()` and
 * `toUIMessageStream({ stream })` read side by side.
 *
 * Run (the garbage collector must be exposed):
 *   node --expose-gc --import tsx scripts/measure-stream-heap.ts
 *
 * Prints one JSON line: `peakGrowthMb` from a run without forced collection, and
 * `peakLiveGrowthMb` from a second run that collects before every sample. Exits with 1 when the peak heap growth is above MAX_PEAK_GROWTH_MB.
 */
import { createRequire } from "node:module";

import type {
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import { isStepCount, streamText, tool, toUIMessageStream } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { z } from "zod";

const STEP_COUNT = 3;
const DELTAS_PER_STEP = 4000;
const CHARACTERS_PER_DELTA = 5;
const STEP_LIMIT = 5;
const SAMPLE_EVERY_CHUNKS = 100;
const MAX_PEAK_GROWTH_MB = 200;
const BYTES_PER_MB = 1024 * 1024;

const USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

const toMb = (bytes: number): number =>
  Math.round((bytes / BYTES_PER_MB) * 10) / 10;

const collectGarbage: (() => void) | undefined = globalThis.gc;
if (!collectGarbage) {
  console.error(
    "global.gc is missing. Run: node --expose-gc --import tsx scripts/measure-stream-heap.ts"
  );
  process.exit(1);
}

const readAiVersion = (): string => {
  const require = createRequire(import.meta.url);
  const packageJson: { version: string } = require("ai/package.json");
  return packageJson.version;
};

/** One model step: `DELTAS_PER_STEP` text deltas, then a finish part. */
const createStepParts = (
  stepIndex: number,
  isLastStep: boolean
): LanguageModelV3StreamPart[] => {
  const textId = `text-${stepIndex}`;
  const parts: LanguageModelV3StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: textId },
  ];
  for (let deltaIndex = 0; deltaIndex < DELTAS_PER_STEP; deltaIndex += 1) {
    parts.push({
      type: "text-delta",
      id: textId,
      delta: "x".repeat(CHARACTERS_PER_DELTA),
    });
  }
  parts.push({ type: "text-end", id: textId });
  if (!isLastStep) {
    parts.push({
      type: "tool-call",
      toolCallId: `call-${stepIndex}`,
      toolName: "noop",
      input: "{}",
    });
  }
  parts.push({
    type: "finish",
    finishReason: isLastStep
      ? { unified: "stop", raw: "stop" }
      : { unified: "tool-calls", raw: "tool_calls" },
    usage: USAGE,
  });
  return parts;
};

const createModel = (): MockLanguageModelV3 => {
  let stepIndex = 0;
  return new MockLanguageModelV3({
    doStream: () => {
      const parts = createStepParts(stepIndex, stepIndex === STEP_COUNT - 1);
      stepIndex += 1;
      return Promise.resolve({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            for (const part of parts) {
              controller.enqueue(part);
            }
            controller.close();
          },
        }),
      });
    },
  });
};

type TurnMeasurement = {
  baselineHeapBytes: number;
  peakHeapBytes: number;
  retainedHeapBytes: number;
  uiChunkCount: number;
  finishedSteps: number;
  durationMs: number;
};

/**
 * Runs the turn once. With `isLiveHeap` the garbage collector runs before every
 * sample, so the peak is live memory; without it the peak also contains garbage
 * that was not collected yet.
 */
const runTurn = async (
  gc: () => void,
  isLiveHeap: boolean
): Promise<TurnMeasurement> => {
  gc();
  const baselineHeapBytes = process.memoryUsage().heapUsed;
  let peakHeapBytes = baselineHeapBytes;
  let textDeltaCount = 0;
  let uiChunkCount = 0;
  let finishedSteps = 0;

  const sampleHeap = (): void => {
    if (isLiveHeap) {
      gc();
    }
    peakHeapBytes = Math.max(peakHeapBytes, process.memoryUsage().heapUsed);
  };

  const tools = {
    noop: tool({
      description: "Does nothing",
      inputSchema: z.object({}),
      execute: async () => "ok",
    }),
  };

  const startedAt = performance.now();
  const result = streamText({
    model: createModel(),
    prompt: "hi",
    tools,
    stopWhen: isStepCount(STEP_LIMIT),
    // Only text deltas set the cadence: SDK 7 reports every part to `onChunk`,
    // SDK 6 only a few types, so counting all chunks is not comparable.
    onChunk: ({ chunk }) => {
      if (chunk.type !== "text-delta") {
        return;
      }
      textDeltaCount += 1;
      if (textDeltaCount % SAMPLE_EVERY_CHUNKS === 0) {
        sampleHeap();
      }
    },
    onStepEnd: () => {
      finishedSteps += 1;
      sampleHeap();
    },
    onEnd: () => {
      sampleHeap();
    },
  });

  const consumeDone = result.consumeStream();
  const uiStreamDone = (async () => {
    const reader = toUIMessageStream({
      stream: result.stream,
      tools,
      sendReasoning: true,
      sendSources: true,
      onError: () => "error",
    }).getReader();
    while (true) {
      const { done } = await reader.read();
      if (done) {
        return;
      }
      uiChunkCount += 1;
    }
  })();
  await Promise.all([consumeDone, uiStreamDone]);
  const durationMs = performance.now() - startedAt;

  gc();
  return {
    baselineHeapBytes,
    peakHeapBytes,
    retainedHeapBytes: process.memoryUsage().heapUsed,
    uiChunkCount,
    finishedSteps,
    durationMs,
  };
};

const run = async (): Promise<void> => {
  const gc = collectGarbage;
  if (!gc) {
    return;
  }
  const lazy = await runTurn(gc, false);
  const live = await runTurn(gc, true);

  const peakGrowthMb = toMb(lazy.peakHeapBytes - lazy.baselineHeapBytes);
  console.log(
    JSON.stringify({
      aiVersion: readAiVersion(),
      steps: lazy.finishedSteps,
      deltas: STEP_COUNT * DELTAS_PER_STEP,
      characters: STEP_COUNT * DELTAS_PER_STEP * CHARACTERS_PER_DELTA,
      uiChunks: lazy.uiChunkCount,
      baselineHeapMb: toMb(lazy.baselineHeapBytes),
      peakHeapMb: toMb(lazy.peakHeapBytes),
      peakGrowthMb,
      peakLiveGrowthMb: toMb(live.peakHeapBytes - live.baselineHeapBytes),
      retainedAfterGcMb: toMb(lazy.retainedHeapBytes),
      durationMs: Math.round(lazy.durationMs * 10) / 10,
    })
  );
  process.exit(peakGrowthMb > MAX_PEAK_GROWTH_MB ? 1 : 0);
};

run().catch((error: unknown) => {
  console.error("measure-stream-heap failed", error);
  process.exit(1);
});
