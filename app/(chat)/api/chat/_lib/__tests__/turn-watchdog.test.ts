import type {
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import { stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createTurnAbort } from "../turn-abort";
import { createTurnLifecycle, createTurnSettlement } from "../turn-lifecycle";
import {
  createTurnWatchdog,
  STALL_FIRST_CHUNK_MS,
  STALL_GAP_MS,
  selectWatchdogMode,
} from "../turn-watchdog";
import { createInFlightStepTracker } from "../usage";

const TEXT = { type: "text-delta" };
const TOOL_CALL = { type: "tool-call", toolCallId: "t" };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("turn watchdog", () => {
  const create = (firstChunkMs?: number) => {
    const onStall = vi.fn();
    const watchdog = createTurnWatchdog({ firstChunkMs, onStall });
    return { watchdog, onStall };
  };

  it("stalls once when silent longer than the gap after a first chunk", () => {
    const { watchdog, onStall } = create();
    watchdog.start();
    watchdog.noteChunk(TEXT, 0);

    vi.advanceTimersByTime(STALL_GAP_MS - 1);
    expect(onStall).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(10 * STALL_GAP_MS);
    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it("never stalls while chunks arrive every 100 s", () => {
    const { watchdog, onStall } = create();
    watchdog.start();

    for (let index = 0; index < 50; index++) {
      vi.advanceTimersByTime(100_000);
      watchdog.noteChunk(TEXT, 0);
    }

    expect(onStall).not.toHaveBeenCalled();
    expect(watchdog.longestSilenceMs).toBe(100_000);
  });

  it("stalls with no first chunk for 300 s on a non-reasoning turn", () => {
    const { watchdog, onStall } = create(STALL_FIRST_CHUNK_MS);
    watchdog.start();

    vi.advanceTimersByTime(STALL_FIRST_CHUNK_MS - 1);
    expect(onStall).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it("has no first-chunk limit when none is given (reasoning turn)", () => {
    const { watchdog, onStall } = create(undefined);
    watchdog.start();

    vi.advanceTimersByTime(10 * 60 * 60 * 1000);

    expect(onStall).not.toHaveBeenCalled();
  });

  it("pauses while a tool is pending and waits for the next first chunk after the step", () => {
    const { watchdog, onStall } = create(STALL_FIRST_CHUNK_MS);
    watchdog.start();
    watchdog.noteChunk(TOOL_CALL, 1);

    vi.advanceTimersByTime(10 * STALL_GAP_MS);
    expect(onStall).not.toHaveBeenCalled();
    expect(watchdog.longestSilenceMs).toBe(0);

    watchdog.noteStepFinished();
    vi.advanceTimersByTime(STALL_FIRST_CHUNK_MS - 1);
    expect(onStall).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it("keeps the clock paused until the last of several tools returns", () => {
    const { watchdog, onStall } = create();
    watchdog.start();
    watchdog.noteChunk(TOOL_CALL, 2);
    vi.advanceTimersByTime(STALL_GAP_MS * 2);
    watchdog.noteChunk(TOOL_CALL, 1);
    vi.advanceTimersByTime(STALL_GAP_MS * 2);

    expect(onStall).not.toHaveBeenCalled();
  });

  it("dispose cancels the timer", () => {
    const { watchdog, onStall } = create(STALL_FIRST_CHUNK_MS);
    watchdog.start();

    watchdog.dispose();
    vi.advanceTimersByTime(10 * STALL_FIRST_CHUNK_MS);

    expect(onStall).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("measures the longest silence without tool time", () => {
    const { watchdog } = create();
    watchdog.start();
    vi.advanceTimersByTime(5000);
    watchdog.noteChunk(TEXT, 0);
    vi.advanceTimersByTime(30_000);
    watchdog.noteChunk(TOOL_CALL, 1);
    vi.advanceTimersByTime(600_000);
    watchdog.noteStepFinished();
    vi.advanceTimersByTime(7000);
    watchdog.noteChunk(TEXT, 0);

    expect(watchdog.longestSilenceMs).toBe(30_000);
  });
});

const USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};
const toolCallsFinish: LanguageModelV3StreamPart = {
  type: "finish",
  finishReason: { unified: "tool-calls", raw: "tool_calls" },
  usage: USAGE,
};

/** Flush promise callbacks without moving the fake clock. */
const flush = () => vi.advanceTimersByTimeAsync(0);

async function until(condition: () => boolean) {
  for (let attempt = 0; attempt < 200 && !condition(); attempt++) {
    await flush();
  }
  if (!condition()) {
    throw new Error("condition not met");
  }
}

/** A real `streamText` wired like text-chat.ts, with the watchdog in the lifecycle. */
function setup(
  firstChunkMs: number | undefined,
  tools?: Parameters<typeof streamText>[0]["tools"],
  mode: "enforce" | "observe" = "enforce"
) {
  const controllers: ReadableStreamDefaultController<LanguageModelV3StreamPart>[] =
    [];
  const model = new MockLanguageModelV3({
    doStream: ({ abortSignal }) => {
      const stream = new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          controllers.push(controller);
          controller.enqueue({ type: "stream-start", warnings: [] });
          abortSignal?.addEventListener("abort", () => {
            try {
              controller.error(abortSignal.reason);
            } catch {
              // already closed
            }
          });
        },
      });
      return Promise.resolve({ stream });
    },
  });
  const turnAbort = createTurnAbort();
  const tracker = createInFlightStepTracker();
  const settlement = createTurnSettlement();
  const outcomes: string[] = [];
  const billAborted = vi.fn(() => Promise.resolve());
  const onStall = vi.fn(() => turnAbort.requestStop("stalled"));
  const billCompleted = vi.fn();
  const onWouldStall = vi.fn();
  const watchdog = createTurnWatchdog({
    mode,
    firstChunkMs,
    onStall,
    onWouldStall,
  });
  const lifecycle = createTurnLifecycle({
    turnAbort,
    tracker,
    settlement,
    billAborted,
    billErrored: () => Promise.resolve(),
    onOutcome: (outcome) => outcomes.push(outcome),
    watchdog,
  });
  settlement.promise.finally(() => watchdog.dispose());

  watchdog.start();
  const result = streamText({
    model,
    prompt: "hi",
    tools,
    stopWhen: stepCountIs(5),
    abortSignal: turnAbort.signal,
    ...lifecycle.callbacks,
    onError: () => lifecycle.onStreamError(),
    onFinish: ({ totalUsage }) => {
      if (lifecycle.beginFinish(totalUsage)) {
        billCompleted();
        lifecycle.completed();
      }
    },
  });
  Promise.resolve(
    result.consumeStream({ onError: () => lifecycle.onStreamError() })
  ).finally(() => lifecycle.streamEnded());

  const push = async (step: number, ...parts: LanguageModelV3StreamPart[]) => {
    await until(() => controllers.length >= step);
    for (const part of parts) {
      controllers[step - 1]?.enqueue(part);
      if (part.type === "finish") {
        controllers[step - 1]?.close();
      }
    }
    await flush();
  };

  return {
    push,
    turnAbort,
    settlement,
    outcomes,
    billAborted,
    billCompleted,
    onStall,
    onWouldStall,
    watchdog,
  };
}

const textStart = (): LanguageModelV3StreamPart => ({
  type: "text-start",
  id: "1",
});
const textDelta = (delta: string): LanguageModelV3StreamPart => ({
  type: "text-delta",
  id: "1",
  delta,
});

describe("watchdog wired into a real streamText turn", () => {
  it("settles the turn once through the stop path after a silent model", async () => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const h = setup(undefined);
    await h.push(1, textStart(), textDelta("Hel"));

    await vi.advanceTimersByTimeAsync(STALL_GAP_MS - 1);
    expect(h.onStall).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await h.settlement.promise;

    expect(h.onStall).toHaveBeenCalledTimes(1);
    expect(h.turnAbort.stopReason).toBe("stalled");
    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.outcomes).toEqual(["aborted"]);
  });

  it("does not stall while a 5 minute tool runs, then waits for the next first chunk", async () => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const slowTool = tool({
      description: "slow tool",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("done"), 300_000);
        }),
    });
    const h = setup(STALL_FIRST_CHUNK_MS, { slowTool });
    await h.push(
      1,
      textStart(),
      textDelta("Working"),
      { type: "tool-call", toolCallId: "t", toolName: "slowTool", input: "{}" },
      toolCallsFinish
    );

    await vi.advanceTimersByTimeAsync(299_000);
    expect(h.onStall).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(h.onStall).not.toHaveBeenCalled();

    // The second step never produces a first chunk.
    await vi.advanceTimersByTimeAsync(STALL_FIRST_CHUNK_MS - 1000);
    expect(h.onStall).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);

    expect(h.onStall).toHaveBeenCalledTimes(1);
    expect(h.turnAbort.stopReason).toBe("stalled");
  });
});

const stopFinish: LanguageModelV3StreamPart = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: USAGE,
};

const wholeToolCall = (toolName: string): LanguageModelV3StreamPart[] => [
  { type: "tool-input-start", id: "c1", toolName },
  { type: "tool-input-delta", id: "c1", delta: "{}" },
  { type: "tool-input-end", id: "c1" },
  { type: "tool-call", toolCallId: "c1", toolName, input: "{}" },
];

const quickTool = tool({
  description: "quick tool",
  inputSchema: z.object({}),
  execute: () => Promise.resolve("ok"),
});

describe("observe mode", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
  });

  it("does not leave the first-output wait on a reasoning chunk", async () => {
    const h = setup(STALL_FIRST_CHUNK_MS, undefined, "observe");
    await h.push(
      1,
      { type: "reasoning-start", id: "r" },
      { type: "reasoning-delta", id: "r", delta: "thinking" }
    );

    await vi.advanceTimersByTimeAsync(STALL_FIRST_CHUNK_MS);
    await h.push(1, textStart(), textDelta("answer"), stopFinish);
    await h.settlement.promise;

    // Only the first-output threshold can have been crossed, never the gap.
    for (const [info] of h.onWouldStall.mock.calls) {
      expect(info.phase).toBe("first-chunk");
      expect(info.lastChunkType).toBe("reasoning-delta");
    }
    expect(h.onStall).not.toHaveBeenCalled();
    expect(h.turnAbort.signal.aborted).toBe(false);
    expect(h.outcomes).toEqual(["completed"]);
  });

  it("only reports a long silence before a whole tool call (the Google shape)", async () => {
    const h = setup(STALL_FIRST_CHUNK_MS, { quickTool }, "observe");
    await h.push(1, textStart(), textDelta("Let me write that."));

    await vi.advanceTimersByTimeAsync(STALL_GAP_MS + 10_000);
    expect(h.onWouldStall).toHaveBeenCalledTimes(1);
    expect(h.onWouldStall.mock.calls[0][0]).toMatchObject({
      phase: "gap",
      lastChunkType: "text-delta",
    });
    expect(h.turnAbort.signal.aborted).toBe(false);

    await h.push(1, ...wholeToolCall("quickTool"), toolCallsFinish);
    await h.push(2, textStart(), textDelta("Done"), stopFinish);
    await h.settlement.promise;

    expect(h.onWouldStall).toHaveBeenCalledTimes(1);
    expect(h.onStall).not.toHaveBeenCalled();
    expect(h.turnAbort.stopReason).toBeUndefined();
    expect(h.billCompleted).toHaveBeenCalledTimes(1);
    expect(h.billAborted).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["completed"]);
  });

  it("does not arm the gap clock while a tool input is open", async () => {
    const h = setup(STALL_FIRST_CHUNK_MS, { quickTool }, "observe");
    await h.push(
      1,
      textStart(),
      textDelta("Writing"),
      { type: "tool-input-start", id: "c1", toolName: "quickTool" },
      { type: "tool-input-delta", id: "c1", delta: "{" }
    );

    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(h.onWouldStall).not.toHaveBeenCalled();
    expect(h.onStall).not.toHaveBeenCalled();
  });

  it("keeps the clock paused while a failing tool runs, until the step ends", async () => {
    const failing = tool({
      description: "fails late",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<string>((_resolve, reject) => {
          setTimeout(() => reject(new Error("boom")), 400_000);
        }),
    });
    const h = setup(STALL_FIRST_CHUNK_MS, { failing }, "observe");
    await h.push(
      1,
      textStart(),
      textDelta("Trying"),
      ...wholeToolCall("failing"),
      toolCallsFinish
    );

    await vi.advanceTimersByTimeAsync(399_000);
    expect(h.onWouldStall).not.toHaveBeenCalled();

    // The tool fails (no chunk reports it), the step ends, the wait restarts.
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(STALL_FIRST_CHUNK_MS - 3000);
    expect(h.onWouldStall).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4000);

    expect(h.onWouldStall).toHaveBeenCalledTimes(1);
    expect(h.onWouldStall.mock.calls[0][0].phase).toBe("first-chunk");
  });
});

describe("parallel tool calls", () => {
  it("stay paused until both returned, then the gap clock runs", () => {
    const onStall = vi.fn();
    const watchdog = createTurnWatchdog({ mode: "enforce", onStall });
    watchdog.start();
    watchdog.noteChunk({ type: "tool-call", toolCallId: "a" }, 1);
    watchdog.noteChunk({ type: "tool-call", toolCallId: "b" }, 2);
    vi.advanceTimersByTime(10 * STALL_GAP_MS);
    watchdog.noteChunk({ type: "tool-result", toolCallId: "a" }, 1);
    vi.advanceTimersByTime(10 * STALL_GAP_MS);
    expect(onStall).not.toHaveBeenCalled();

    watchdog.noteChunk({ type: "tool-result", toolCallId: "b" }, 0);
    vi.advanceTimersByTime(STALL_GAP_MS);

    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it("observe mode reports once and measures on", () => {
    const onWouldStall = vi.fn();
    const watchdog = createTurnWatchdog({ mode: "observe", onWouldStall });
    watchdog.start();
    watchdog.noteChunk(TEXT, 0);

    vi.advanceTimersByTime(3 * STALL_GAP_MS);
    watchdog.noteChunk(TEXT, 0);
    vi.advanceTimersByTime(3 * STALL_GAP_MS);

    expect(onWouldStall).toHaveBeenCalledTimes(1);
    expect(watchdog.wouldStall).toBe(true);
    expect(watchdog.longestSilenceMs).toBe(3 * STALL_GAP_MS);
  });
});

describe("selectWatchdogMode", () => {
  it("enforces only a tool-less non-reasoning turn", () => {
    expect(
      selectWatchdogMode({ hasTools: false, isCertainlyNonReasoning: true })
    ).toBe("enforce");
    expect(
      selectWatchdogMode({ hasTools: true, isCertainlyNonReasoning: true })
    ).toBe("observe");
    expect(
      selectWatchdogMode({ hasTools: false, isCertainlyNonReasoning: false })
    ).toBe("observe");
  });
});
