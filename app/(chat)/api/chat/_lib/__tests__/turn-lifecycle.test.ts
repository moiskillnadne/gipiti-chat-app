import type {
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import { isStepCount, streamText, tool } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createTurnAbort,
  DEADLINE_MARGIN_MS,
  DEFERRAL_CAP_MS,
  type TurnAbortOptions,
} from "../turn-abort";
import {
  closeStreamOnForcedAbort,
  createTurnLifecycle,
  createTurnSettlement,
  ON_CHUNK_FORWARDED_TYPES,
  type TurnOutcome,
  waitForSettlement,
} from "../turn-lifecycle";
import {
  computeAbortedTurnUsage,
  computeErroredTurnUsage,
  createInFlightStepTracker,
  usageChargeUsd,
} from "../usage";
import { EMPTY_USAGE } from "./fixtures/two-step-turn";

const USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

const toolCallsFinish: LanguageModelV3StreamPart = {
  type: "finish",
  finishReason: { unified: "tool-calls", raw: "tool_calls" },
  usage: USAGE,
};
const stopFinish: LanguageModelV3StreamPart = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: USAGE,
};

/** Poll until the condition holds (no assertions, usable outside `it`). */
const until = (condition: () => boolean) =>
  vi.waitFor(() => {
    if (!condition()) {
      throw new Error("condition not met yet");
    }
  });

/**
 * A model whose stream the test drives by hand. Like a real fetch body, the
 * stream errors with `signal.reason` as soon as the request is aborted.
 */
function createControlledModel() {
  const controllers: ReadableStreamDefaultController<LanguageModelV3StreamPart>[] =
    [];
  let nextRequestError: Error | undefined;
  const model = new MockLanguageModelV3({
    doStream: ({ abortSignal }) => {
      // A real fetch on an already aborted signal rejects at once.
      if (abortSignal?.aborted) {
        return Promise.reject(abortSignal.reason);
      }
      if (nextRequestError) {
        const error = nextRequestError;
        nextRequestError = undefined;
        return Promise.reject(error);
      }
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
  /** Feed the newest model stream; a `finish` part also closes it. */
  const push = async (...parts: LanguageModelV3StreamPart[]) => {
    await until(() => controllers.length > 0);
    const controller = controllers.at(-1);
    for (const part of parts) {
      controller?.enqueue(part);
      if (part.type === "finish") {
        controller?.close();
      }
    }
  };
  /** Error the newest model stream, like a dropped connection mid-response. */
  const fail = async (error: Error) => {
    await until(() => controllers.length > 0);
    controllers.at(-1)?.error(error);
  };
  /** Make the next model request fail before it streams (e.g. an HTTP 500). */
  const rejectNextRequest = (error: Error) => {
    nextRequestError = error;
  };
  return {
    model,
    push,
    fail,
    rejectNextRequest,
    calls: () => controllers.length,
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

type BillAborted = Parameters<typeof createTurnLifecycle>[0]["billAborted"];
type BillErrored = Parameters<typeof createTurnLifecycle>[0]["billErrored"];

type Harness = ReturnType<typeof setup>;

/** Wire the lifecycle into a real `streamText` exactly as text-chat.ts does. */
function setup({
  tools,
  abortControl,
  abortOptions,
  bill,
  billError,
  tracker: trackerOverride,
  watchdog,
  afterLifecycleChunk,
  stepLimit = 5,
}: {
  tools?: Parameters<typeof streamText>[0]["tools"];
  /** Replace the turn abort (e.g. to abort with a non-AbortError reason). */
  abortControl?: ReturnType<typeof createTurnAbort>;
  abortOptions?: TurnAbortOptions;
  /** What billing does with the stopped turn (default: nothing). */
  bill?: BillAborted;
  /** What billing does with a turn whose stream failed (default: nothing). */
  billError?: BillErrored;
  /** Replace the tracker (e.g. with a recording wrapper). */
  tracker?: ReturnType<typeof createInFlightStepTracker>;
  /** Fed by the lifecycle like the real watchdog. */
  watchdog?: Parameters<typeof createTurnLifecycle>[0]["watchdog"];
  /** Called with every chunk `streamText` reports, after the lifecycle saw it. */
  afterLifecycleChunk?: (chunk: { type: string }) => void;
  /** Steps the loop may run before `isStepCount` stops it (default 5). */
  stepLimit?: number;
} = {}) {
  const { model, push, fail, rejectNextRequest, calls } =
    createControlledModel();
  const turnAbort = abortControl ?? createTurnAbort(abortOptions);
  const tracker = trackerOverride ?? createInFlightStepTracker();
  const settlement = createTurnSettlement();
  const outcomes: TurnOutcome[] = [];
  const billAborted = vi.fn<BillAborted>(bill ?? (() => Promise.resolve()));
  const billErrored = vi.fn<BillErrored>(
    billError ?? (() => Promise.resolve())
  );
  const billCompleted = vi.fn();

  const lifecycle = createTurnLifecycle({
    turnAbort,
    tracker,
    settlement,
    billAborted,
    billErrored,
    onOutcome: (outcome) => outcomes.push(outcome),
    watchdog,
  });

  const result = streamText({
    model,
    prompt: "hi",
    tools,
    stopWhen: isStepCount(stepLimit),
    abortSignal: turnAbort.signal,
    ...lifecycle.callbacks,
    onChunk: (event) => {
      lifecycle.callbacks.onChunk(event);
      afterLifecycleChunk?.(event.chunk);
    },
    onError: () => lifecycle.onStreamError(),
    // Same decision as text-chat.ts: it lives in the lifecycle.
    onEnd: ({ usage }) => {
      if (!lifecycle.beginFinish(usage)) {
        return;
      }
      billCompleted();
      lifecycle.completed();
    },
  });

  // The UI stream the route persists from, closed on a forced abort.
  const uiParts: string[] = [];
  const uiDone = (async () => {
    const reader = closeStreamOnForcedAbort(
      result.toUIMessageStream(),
      turnAbort
    ).getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          return;
        }
        uiParts.push(value.type);
      }
    } catch (error) {
      uiParts.push(`throw:${String(error)}`);
    }
  })();

  const consumed = Promise.resolve(
    result.consumeStream({ onError: () => lifecycle.onStreamError() })
  ).finally(() => lifecycle.streamEnded());

  const partTypes: string[] = [];
  const drained = (async () => {
    try {
      for await (const part of result.fullStream) {
        partTypes.push(part.type);
      }
    } catch (error) {
      partTypes.push(`throw:${String(error)}`);
    }
  })();

  return {
    push,
    fail,
    rejectNextRequest,
    calls,
    turnAbort,
    tracker,
    settlement,
    outcomes,
    billAborted,
    billErrored,
    billCompleted,
    lifecycle,
    partTypes,
    uiParts,
    uiDone,
    finished: () =>
      Promise.all([consumed, drained, uiDone, settlement.promise]),
  };
}

/** Let queued promise callbacks and zero-delay timers run. */
const flushMacrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

const waitForOutput = (h: Harness, text: string) =>
  until(() => h.tracker.outputText() === text);

afterEach(() => {
  vi.useRealTimers();
});

describe("turn lifecycle with a real streamText", () => {
  it("a stop mid-stream settles the turn exactly once and charges", async () => {
    const h = setup();
    await h.push(textStart(), textDelta("Hello"), textDelta(" wor"));
    await waitForOutput(h, "Hello wor");

    h.turnAbort.requestAbort();
    await h.finished();

    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.billAborted).toHaveBeenCalledWith({
      steps: [],
      inFlightOutputText: "Hello wor",
      atStepBoundary: false,
    });
    expect(h.billCompleted).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["aborted"]);
    expect(h.partTypes.at(-1)).toBe("abort");
    expect(h.turnAbort.requestedAt).toBeInstanceOf(Date);
  });

  it("aborts with an AbortError, which streamText treats as an abort", () => {
    const turnAbort = createTurnAbort();
    turnAbort.requestAbort();

    expect(turnAbort.signal.aborted).toBe(true);
    expect(turnAbort.signal.reason).toBeInstanceOf(DOMException);
    expect(turnAbort.signal.reason.name).toBe("AbortError");
  });

  it("an abort with a string reason is an ordinary abort and is settled once", async () => {
    // On SDK 6 a string abort reason made the body reader reject with that
    // string, and streamText errored the stream instead of aborting, never
    // calling onAbort / onEnd (hence the safety net in `streamEnded`). On SDK 7
    // an abort with any reason is a normal abort: the last part is `abort`.
    // The safety net itself is covered by the stream-error tests below.
    const controller = new AbortController();
    const abortControl = {
      ...createTurnAbort(),
      signal: controller.signal,
    };
    const h = setup({ abortControl });
    await h.push(textStart(), textDelta("partial"));
    await waitForOutput(h, "partial");

    controller.abort("user-stop");
    await h.finished();

    expect(h.partTypes.at(-1)).toBe("abort");
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.billAborted).toHaveBeenCalledWith({
      steps: [],
      inFlightOutputText: "partial",
      atStepBoundary: false,
    });
    expect(h.outcomes).toEqual(["aborted"]);
  });

  it("settles once even when the abort and error paths both fire", async () => {
    const h = setup();
    await h.push(textStart(), textDelta("x"));
    await waitForOutput(h, "x");

    h.turnAbort.requestAbort();
    h.lifecycle.onStreamError();
    h.lifecycle.settleAborted();
    await h.finished();

    expect(h.billAborted).toHaveBeenCalledTimes(1);
  });

  it("a normal finish is billed by the completion path and resolves the settlement", async () => {
    const h = setup();
    await h.push(textStart(), textDelta("Done"), stopFinish);
    // The stream must be closed for the turn to end.
    await vi.waitFor(() => expect(h.billCompleted).toHaveBeenCalledTimes(1));
    await h.finished();

    expect(h.billAborted).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["completed"]);
  });

  it("error part then finish: reported errored, billed once by completion", async () => {
    const h = setup();
    await h.push(textStart(), textDelta("x"), {
      type: "error",
      error: new Error("provider hiccup"),
    });
    await h.push(stopFinish);
    await h.finished();

    expect(h.billCompleted).toHaveBeenCalledTimes(1);
    expect(h.billErrored).not.toHaveBeenCalled();
    expect(h.billAborted).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["errored"]);
    expect(h.turnAbort.signal.aborted).toBe(false);
  });

  it("defers a stop until the running tool call returns, then aborts without losing its result", async () => {
    let release: (value: { ok: true }) => void = vi.fn();
    const slow = tool({
      description: "slow tool",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<{ ok: true }>((resolve) => {
          release = resolve;
        }),
    });
    const h = setup({ tools: { slow } });
    await h.push(
      textStart(),
      textDelta("Drawing"),
      {
        type: "tool-call",
        toolCallId: "t1",
        toolName: "slow",
        input: "{}",
      },
      toolCallsFinish
    );
    await vi.waitFor(() => expect(h.tracker.pendingToolCalls()).toBe(1));

    h.turnAbort.requestAbort();

    expect(h.turnAbort.signal.aborted).toBe(false);
    expect(h.billAborted).not.toHaveBeenCalled();

    release({ ok: true });
    await h.finished();

    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(h.partTypes).toContain("tool-result");
    expect(h.partTypes.indexOf("tool-result")).toBeLessThan(
      h.partTypes.indexOf("abort")
    );
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    // Released at the end of the step: the step is finished and recorded
    // (real usage), nothing is left running.
    const billed = h.billAborted.mock.calls[0]?.[0];
    expect(billed?.steps).toHaveLength(1);
    expect(billed?.inFlightOutputText).toBe("");
    expect(billed?.atStepBoundary).toBe(true);
  });

  it("with parallel tool calls the stop waits for the last one", async () => {
    const releases: Array<() => void> = [];
    const parallel = tool({
      description: "parallel tool",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<string>((resolve) => {
          releases.push(() => resolve("done"));
        }),
    });
    const h = setup({ tools: { parallel } });
    await h.push(
      textStart(),
      textDelta("Two"),
      { type: "tool-call", toolCallId: "a", toolName: "parallel", input: "{}" },
      { type: "tool-call", toolCallId: "b", toolName: "parallel", input: "{}" },
      toolCallsFinish
    );
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    h.turnAbort.requestAbort();

    releases[0]?.();
    await vi.waitFor(() => expect(h.tracker.pendingToolCalls()).toBe(1));
    expect(h.turnAbort.signal.aborted).toBe(false);

    releases[1]?.();
    await h.finished();

    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(h.partTypes.filter((type) => type === "tool-result")).toHaveLength(
      2
    );
    expect(h.billAborted).toHaveBeenCalledTimes(1);
  });

  it("a failing tool does not block a deferred stop: the end of the step opens the gate", async () => {
    let fail: () => void = vi.fn();
    const broken = tool({
      description: "broken tool",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<string>((_, reject) => {
          fail = () => reject(new Error("tool failed"));
        }),
    });
    const h = setup({ tools: { broken } });
    await h.push(
      textStart(),
      textDelta("Trying"),
      { type: "tool-call", toolCallId: "e", toolName: "broken", input: "{}" },
      toolCallsFinish
    );
    await vi.waitFor(() => expect(h.tracker.pendingToolCalls()).toBe(1));
    h.turnAbort.requestAbort();
    expect(h.turnAbort.signal.aborted).toBe(false);

    // The tool-error is invisible to onChunk, so the call stays pending until
    // the step finishes.
    fail();
    await h.finished();

    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.billAborted.mock.calls[0]?.[0].atStepBoundary).toBe(true);
  });

  it("a stop in the middle of step 2 settles through the finish path with the finished step", async () => {
    const quick = tool({
      description: "quick tool",
      inputSchema: z.object({}),
      execute: () => Promise.resolve("ok"),
    });
    const h = setup({ tools: { quick } });
    await h.push(
      { type: "tool-call", toolCallId: "q", toolName: "quick", input: "{}" },
      toolCallsFinish
    );
    // Step 2 starts and streams some text.
    await until(() => h.calls() === 2);
    await h.push(textStart(), textDelta("Part"));
    await waitForOutput(h, "Part");

    h.turnAbort.requestAbort();
    await h.finished();

    expect(h.billAborted).toHaveBeenCalledTimes(1);
    const billed = h.billAborted.mock.calls[0]?.[0];
    expect(billed?.steps).toHaveLength(1);
    expect(billed?.inFlightOutputText).toBe("Part");
    expect(billed?.atStepBoundary).toBe(false);
    expect(h.billCompleted).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["aborted"]);
  });
});

describe("when a tool starts", () => {
  const buildProbeTool = () => {
    const execute = vi.fn(() => Promise.resolve("ok"));
    const probe = tool({
      description: "probe tool",
      inputSchema: z.object({}),
      execute,
    });
    return { probe, execute };
  };
  const probeCall: LanguageModelV3StreamPart = {
    type: "tool-call",
    toolCallId: "p",
    toolName: "probe",
    input: "{}",
  };
  const lengthFinish: LanguageModelV3StreamPart = {
    type: "finish",
    finishReason: { unified: "length", raw: "max_tokens" },
    usage: USAGE,
  };

  it("does not run before the step's finish part and runs right after it", async () => {
    const { probe, execute } = buildProbeTool();
    const h = setup({ tools: { probe } });
    await h.push(textStart(), textDelta("Calling"), probeCall);
    await until(() => h.tracker.pendingToolCalls() === 1);
    await flushMacrotasks();

    expect(execute).not.toHaveBeenCalled();

    await h.push(toolCallsFinish);
    await until(() => execute.mock.calls.length === 1);
    await until(() => h.calls() === 2);
    await h.push(textStart(), textDelta("Done"), stopFinish);
    await h.finished();

    expect(execute).toHaveBeenCalledTimes(1);
    expect(h.partTypes).toContain("tool-result");
    expect(h.outcomes).toEqual(["completed"]);
  });

  it("does not run when the step ends with length, and the turn ends without a stuck gate", async () => {
    const { probe, execute } = buildProbeTool();
    const h = setup({ tools: { probe } });
    await h.push(textStart(), textDelta("Calling"), probeCall, lengthFinish);
    await vi.waitFor(() => expect(h.billCompleted).toHaveBeenCalledTimes(1));
    await h.finished();

    expect(execute).not.toHaveBeenCalled();
    // No second step: the unanswered call does not continue the turn.
    expect(h.calls()).toBe(1);
    expect(h.tracker.pendingToolCalls()).toBe(0);
    expect(h.outcomes).toEqual(["completed"]);
    expect(h.billAborted).not.toHaveBeenCalled();

    // A stop after the step is not deferred behind the call that never ran.
    h.turnAbort.requestAbort();
    expect(h.turnAbort.signal.aborted).toBe(true);
  });

  it("a stop requested before the finish part is released by the end of that step", async () => {
    const { probe, execute } = buildProbeTool();
    const h = setup({ tools: { probe } });
    await h.push(textStart(), textDelta("Calling"), probeCall);
    await until(() => h.tracker.pendingToolCalls() === 1);
    // The stop lands while the step has the call but is not over yet.
    h.turnAbort.requestAbort();
    expect(h.turnAbort.signal.aborted).toBe(false);
    await h.push(lengthFinish);
    await h.finished();

    expect(execute).not.toHaveBeenCalled();
    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(h.tracker.pendingToolCalls()).toBe(0);
    expect(h.outcomes).toEqual(["aborted"]);
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.billAborted.mock.calls[0]?.[0].atStepBoundary).toBe(true);
    expect(h.billCompleted).not.toHaveBeenCalled();
  });

  it("a stop between the tool call and the finish part still lets the tool run to its result", async () => {
    let release: (value: { ok: true }) => void = vi.fn();
    const execute = vi.fn(
      () =>
        new Promise<{ ok: true }>((resolve) => {
          release = resolve;
        })
    );
    const slow = tool({
      description: "slow tool",
      inputSchema: z.object({}),
      execute,
    });
    const h = setup({ tools: { slow } });
    await h.push(textStart(), textDelta("Drawing"), {
      type: "tool-call",
      toolCallId: "s",
      toolName: "slow",
      input: "{}",
    });
    await until(() => h.tracker.pendingToolCalls() === 1);

    h.turnAbort.requestAbort();
    expect(h.turnAbort.signal.aborted).toBe(false);
    expect(execute).not.toHaveBeenCalled();

    await h.push(toolCallsFinish);
    await until(() => execute.mock.calls.length === 1);
    // Started although the stop was already requested; still deferred.
    expect(h.turnAbort.signal.aborted).toBe(false);
    expect(h.billAborted).not.toHaveBeenCalled();

    release({ ok: true });
    await h.finished();

    expect(h.partTypes.indexOf("tool-result")).toBeGreaterThan(-1);
    expect(h.partTypes.indexOf("tool-result")).toBeLessThan(
      h.partTypes.indexOf("abort")
    );
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    const billed = h.billAborted.mock.calls[0]?.[0];
    expect(billed?.steps).toHaveLength(1);
    expect(billed?.atStepBoundary).toBe(true);
    expect(h.outcomes).toEqual(["aborted"]);
  });
});

describe("billing of a deferred stop", () => {
  const STEP_COST_USD = 0.5;
  const IMAGE_COST_USD = 0.25;
  const stepFinish: LanguageModelV3StreamPart = {
    ...toolCallsFinish,
    providerMetadata: { gateway: { cost: String(STEP_COST_USD) } },
  };
  const accumulator = () => ({
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCost: 0,
    generationCount: 0,
  });

  /** Billing exactly as text-chat.ts does it, minus the DB. */
  const realBilling = (
    imageUsage: ReturnType<typeof accumulator>,
    sink: { usage?: ReturnType<typeof computeAbortedTurnUsage> }
  ): BillAborted => {
    return (input) => {
      sink.usage = computeAbortedTurnUsage({
        ...input,
        promptText: "x".repeat(4000),
        accumulator: imageUsage,
        modelId: "openai/gpt-4o",
        catalog: undefined,
      });
      return Promise.resolve();
    };
  };

  it("tool succeeds: the step's real usage and cost are billed, not an estimate", async () => {
    const imageUsage = accumulator();
    const sink: { usage?: ReturnType<typeof computeAbortedTurnUsage> } = {};
    let release: (value: string) => void = vi.fn();
    const slow = tool({
      description: "slow tool",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<string>((resolve) => {
          release = (value) => {
            imageUsage.totalCost += IMAGE_COST_USD;
            resolve(value);
          };
        }),
    });
    const h = setup({
      tools: { slow },
      bill: realBilling(imageUsage, sink),
    });
    await h.push(
      textStart(),
      textDelta("Drawing"),
      { type: "tool-call", toolCallId: "t", toolName: "slow", input: "{}" },
      stepFinish
    );
    await until(() => h.tracker.pendingToolCalls() === 1);
    h.turnAbort.requestAbort();
    release("done");
    await h.finished();

    const billed = h.billAborted.mock.calls[0]?.[0];
    expect(billed?.atStepBoundary).toBe(true);
    // The step finished with its real usage (the finish-step is not dropped).
    expect(billed?.steps).toHaveLength(1);
    expect(sink.usage?.inputTokens).toBe(10);
    expect(sink.usage?.outputTokens).toBe(5);
    expect(usageChargeUsd(sink.usage as never)).toBeCloseTo(
      STEP_COST_USD + IMAGE_COST_USD
    );
    // The tool result reached the UI before the abort.
    expect(h.uiParts).toContain("tool-output-available");
  });

  it("tool fails: only the finished step is billed, no phantom next step", async () => {
    const imageUsage = accumulator();
    const sink: { usage?: ReturnType<typeof computeAbortedTurnUsage> } = {};
    let fail: () => void = vi.fn();
    const broken = tool({
      description: "broken tool",
      inputSchema: z.object({}),
      execute: () =>
        new Promise<string>((_, reject) => {
          fail = () => reject(new Error("tool failed"));
        }),
    });
    const h = setup({
      tools: { broken },
      bill: realBilling(imageUsage, sink),
    });
    await h.push(
      textStart(),
      textDelta("Trying"),
      { type: "tool-call", toolCallId: "t", toolName: "broken", input: "{}" },
      stepFinish
    );
    await until(() => h.tracker.pendingToolCalls() === 1);
    h.turnAbort.requestAbort();
    fail();
    await h.finished();

    expect(h.billAborted.mock.calls[0]?.[0].atStepBoundary).toBe(true);
    // Exactly the finished step: nothing is estimated for a request that
    // never left the server (the prompt alone would be ~1000 tokens).
    expect(sink.usage?.inputTokens).toBe(10);
    expect(sink.usage?.outputTokens).toBe(5);
    expect(usageChargeUsd(sink.usage as never)).toBeCloseTo(STEP_COST_USD);
  });

  it("a stop in the middle of a step still estimates the running step", async () => {
    const imageUsage = accumulator();
    const sink: { usage?: ReturnType<typeof computeAbortedTurnUsage> } = {};
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const h = setup({ bill: realBilling(imageUsage, sink) });
    await h.push(textStart(), textDelta("a".repeat(400)));
    await waitForOutput(h, "a".repeat(400));
    h.turnAbort.requestAbort();
    await h.finished();

    expect(h.billAborted.mock.calls[0]?.[0].atStepBoundary).toBe(false);
    // Prompt (4000 chars) + 400 chars of output, estimated (it is unpriced
    // here: no catalog, so the estimate shows up in the alarm only).
    expect(warn).toHaveBeenCalledWith(
      "[ALARM-USAGE] aborted step unpriced",
      expect.objectContaining({
        runningInputTokens: 1000,
        runningOutputTokens: 100,
      })
    );
  });
});

describe("billing of a stream error (no stop)", () => {
  const STEP_COST_USD = 0.5;
  const IMAGE_COST_USD = 0.25;
  const pricedToolStep: LanguageModelV3StreamPart = {
    ...toolCallsFinish,
    providerMetadata: { gateway: { cost: String(STEP_COST_USD) } },
  };
  const accumulator = () => ({
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCost: 0,
    generationCount: 0,
  });

  /** Billing exactly as text-chat.ts does it, minus the DB. */
  const realBilling = (
    imageUsage: ReturnType<typeof accumulator>,
    sink: { usage?: ReturnType<typeof computeErroredTurnUsage> }
  ): BillErrored => {
    return ({ steps }) => {
      sink.usage = computeErroredTurnUsage({
        steps,
        accumulator: imageUsage,
        modelId: "openai/gpt-4o",
        catalog: undefined,
      });
      return Promise.resolve();
    };
  };

  it("a dropped connection in step 2 bills step 1 and the image cost, once, without an estimate", async () => {
    const imageUsage = accumulator();
    const sink: { usage?: ReturnType<typeof computeErroredTurnUsage> } = {};
    const drawImage = tool({
      description: "image tool",
      inputSchema: z.object({}),
      execute: () => {
        imageUsage.totalCost += IMAGE_COST_USD;
        imageUsage.generationCount += 1;
        return Promise.resolve("image.png");
      },
    });
    const h = setup({
      tools: { drawImage },
      billError: realBilling(imageUsage, sink),
    });
    await h.push(
      {
        type: "tool-call",
        toolCallId: "i",
        toolName: "drawImage",
        input: "{}",
      },
      pricedToolStep
    );
    await until(() => h.calls() === 2);
    await h.push(textStart(), textDelta("b".repeat(4000)));
    await waitForOutput(h, "b".repeat(4000));

    await h.fail(new Error("socket hang up"));
    await h.finished();

    // Neither onFinish nor onAbort ran: only the error path billed the turn.
    expect(h.billCompleted).not.toHaveBeenCalled();
    expect(h.billAborted).not.toHaveBeenCalled();
    expect(h.billErrored).toHaveBeenCalledTimes(1);
    expect(h.billErrored.mock.calls[0]?.[0].steps).toHaveLength(1);
    expect(h.outcomes).toEqual(["errored"]);
    // Step 1 at its gateway cost plus the image; the 4000 chars of the failed
    // step 2 (~1000 tokens) are not estimated.
    expect(usageChargeUsd(sink.usage as never)).toBeCloseTo(
      STEP_COST_USD + IMAGE_COST_USD
    );
    expect(sink.usage?.inputTokens).toBe(10);
    expect(sink.usage?.outputTokens).toBe(5);
    expect(h.turnAbort.signal.aborted).toBe(false);
  });

  it("a dropped connection in step 1 bills nothing: the tool had not started yet", async () => {
    const imageUsage = accumulator();
    const sink: { usage?: ReturnType<typeof computeErroredTurnUsage> } = {};
    const execute = vi.fn(() => {
      imageUsage.totalCost += IMAGE_COST_USD;
      return Promise.resolve("image.png");
    });
    const drawImage = tool({
      description: "image tool",
      inputSchema: z.object({}),
      execute,
    });
    const h = setup({
      tools: { drawImage },
      billError: realBilling(imageUsage, sink),
    });
    await h.push(textStart(), textDelta("Here it is"), {
      type: "tool-call",
      toolCallId: "i",
      toolName: "drawImage",
      input: "{}",
    });
    // A tool starts when the step's `finish` part arrives, not with its call.
    await until(() => h.tracker.pendingToolCalls() === 1);

    await h.fail(new Error("socket hang up"));
    await h.finished();

    expect(execute).not.toHaveBeenCalled();
    expect(h.billErrored).toHaveBeenCalledTimes(1);
    expect(h.billErrored).toHaveBeenCalledWith({ steps: [] });
    expect(usageChargeUsd(sink.usage as never)).toBe(0);
    expect(h.outcomes).toEqual(["errored"]);
  });

  it("a first request that fails settles the turn with nothing to bill", async () => {
    const imageUsage = accumulator();
    const sink: { usage?: ReturnType<typeof computeErroredTurnUsage> } = {};
    // Earlier tests leave console.warn spied: start from a clean call list.
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    warn.mockClear();
    const h = setup({ billError: realBilling(imageUsage, sink) });
    h.rejectNextRequest(new Error("HTTP 500"));
    await h.finished();

    expect(h.billErrored).toHaveBeenCalledTimes(1);
    expect(h.billErrored).toHaveBeenCalledWith({ steps: [] });
    expect(sink.usage?.costUSD?.totalUSD).toBe(0);
    // An empty turn is priced at zero, not reported as an unpriced model.
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining("[ALARM-USAGE]No gateway cost"),
      expect.anything()
    );
    expect(h.outcomes).toEqual(["errored"]);
  });

  it("failed step 2 request reaching onFinish: reported errored, billed once", async () => {
    const quick = tool({
      description: "quick tool",
      inputSchema: z.object({}),
      execute: () => Promise.resolve("ok"),
    });
    const h = setup({ tools: { quick } });
    await h.push({
      type: "tool-call",
      toolCallId: "q",
      toolName: "quick",
      input: "{}",
    });
    // Step 1's request is open: the failure applies to step 2's request.
    h.rejectNextRequest(new Error("HTTP 500"));
    await h.push(pricedToolStep);
    await h.finished();

    expect(h.billCompleted).toHaveBeenCalledTimes(1);
    expect(h.billErrored).not.toHaveBeenCalled();
    expect(h.billAborted).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["errored"]);
  });

  describe("a stream error that still reaches onEnd", () => {
    const quick = () =>
      tool({
        description: "quick tool",
        inputSchema: z.object({}),
        execute: () => Promise.resolve("ok"),
      });
    const quickCall: LanguageModelV3StreamPart = {
      type: "tool-call",
      toolCallId: "q",
      toolName: "quick",
      input: "{}",
    };
    const errorFinish: LanguageModelV3StreamPart = {
      type: "finish",
      finishReason: { unified: "error", raw: undefined },
      usage: EMPTY_USAGE,
    };

    /** What happened to the turn, as counts and outcomes. */
    const summarize = (h: Harness) => ({
      completedBills: h.billCompleted.mock.calls.length,
      erroredBills: h.billErrored.mock.calls.length,
      abortedBills: h.billAborted.mock.calls.length,
      outcomes: h.outcomes,
    });
    const billedOnceByCompletionPath = {
      completedBills: 1,
      erroredBills: 0,
      abortedBills: 0,
      outcomes: ["errored"],
    };

    it("step 2 request rejected after a tool step (case A)", async () => {
      // Arrange
      const h = setup({ tools: { quick: quick() } });
      await h.push(quickCall);
      h.rejectNextRequest(
        new Error("Requests ending with a model turn are not supported.")
      );

      // Act
      await h.push(toolCallsFinish);
      await h.finished();

      // Assert
      expect(summarize(h)).toEqual(billedOnceByCompletionPath);
      await expect(h.settlement.promise).resolves.toBeUndefined();
    });

    it("step 2 with an error part then an error finish (case C)", async () => {
      // Arrange
      const h = setup({ tools: { quick: quick() } });
      await h.push(quickCall, toolCallsFinish);
      await until(() => h.calls() === 2);

      // Act
      await h.push(
        { type: "error", error: new Error("provider failed") },
        errorFinish
      );
      await h.finished();

      // Assert
      expect(summarize(h)).toEqual(billedOnceByCompletionPath);
      await expect(h.settlement.promise).resolves.toBeUndefined();
    });

    it("a single step with an error part then a finish (case E)", async () => {
      // Arrange
      const h = setup();

      // Act
      await h.push(
        { type: "error", error: new Error("provider failed") },
        {
          type: "finish",
          finishReason: { unified: "other", raw: undefined },
          usage: USAGE,
        }
      );
      await h.finished();

      // Assert
      expect(summarize(h)).toEqual(billedOnceByCompletionPath);
      await expect(h.settlement.promise).resolves.toBeUndefined();
    });
  });

  it("an error after a stop is billed as stopped, not as errored", async () => {
    const controller = new AbortController();
    const abortControl = { ...createTurnAbort(), signal: controller.signal };
    const h = setup({ abortControl });
    await h.push(textStart(), textDelta("partial"));
    await waitForOutput(h, "partial");

    controller.abort("user-stop");
    await h.finished();

    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.billErrored).not.toHaveBeenCalled();
    expect(h.outcomes).toEqual(["aborted"]);
  });
});

describe("forced abort of a hung tool", () => {
  it("settles the turn, bills it and closes the UI stream after the cap", async () => {
    const hung = tool({
      description: "hung tool",
      inputSchema: z.object({}),
      execute: () => new Promise<string>(vi.fn()),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const h = setup({ tools: { hung } });
    await h.push(
      textStart(),
      textDelta("Working"),
      { type: "tool-call", toolCallId: "h", toolName: "hung", input: "{}" },
      toolCallsFinish
    );
    await until(() => h.tracker.pendingToolCalls() === 1);

    vi.useFakeTimers();
    h.turnAbort.requestAbort();
    await vi.advanceTimersByTimeAsync(DEFERRAL_CAP_MS - 1);
    expect(h.turnAbort.signal.aborted).toBe(false);
    expect(h.billAborted).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2);
    vi.useRealTimers();
    await Promise.all([h.settlement.promise, h.uiDone]);

    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      "[chat-stop] forced abort, tool still running"
    );
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    expect(h.billAborted.mock.calls[0]?.[0].inFlightOutputText).toContain(
      "Working"
    );
    expect(h.outcomes).toEqual(["aborted"]);
  });
});

describe("forced abort with a pending image generation", () => {
  it("waits for the function deadline, not the 45s cap, so the image cost can land", async () => {
    const generateImage = tool({
      description: "slow image tool",
      inputSchema: z.object({}),
      execute: () => new Promise<string>(vi.fn()),
    });
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const startedAt = Date.now();
    const maxDurationMs = 300_000;
    const h = setup({
      tools: { generateImage },
      abortOptions: { startedAt, maxDurationMs },
    });
    await h.push(
      textStart(),
      textDelta("Drawing"),
      {
        type: "tool-call",
        toolCallId: "i",
        toolName: "generateImage",
        input: "{}",
      },
      toolCallsFinish
    );
    await until(() => h.tracker.hasPendingTool("generateImage"));

    vi.useFakeTimers();
    h.turnAbort.requestAbort();
    await vi.advanceTimersByTimeAsync(DEFERRAL_CAP_MS * 2);
    expect(h.turnAbort.signal.aborted).toBe(false);
    expect(h.billAborted).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(
      maxDurationMs - DEADLINE_MARGIN_MS - DEFERRAL_CAP_MS * 2 + 1
    );
    vi.useRealTimers();
    await h.settlement.promise;

    expect(h.turnAbort.signal.aborted).toBe(true);
    expect(h.billAborted).toHaveBeenCalledTimes(1);
  });
});

describe("turn lifecycle callbacks", () => {
  const step = (inputTokens: number) => ({
    usage: { inputTokens, outputTokens: 1, totalTokens: inputTokens + 1 },
  });

  const build = () => {
    const tracker = createInFlightStepTracker();
    const billAborted = vi.fn(() => Promise.resolve());
    const billErrored = vi.fn<BillErrored>(() => Promise.resolve());
    const onOutcome = vi.fn<(outcome: TurnOutcome) => void>();
    const settlement = createTurnSettlement();
    const lifecycle = createTurnLifecycle({
      turnAbort: createTurnAbort(),
      tracker,
      settlement,
      billAborted,
      billErrored,
      onOutcome,
    });
    return {
      tracker,
      billAborted,
      billErrored,
      onOutcome,
      settlement,
      lifecycle,
    };
  };

  it("snapshots finished steps and in-flight text together, immune to later pushes", () => {
    const { lifecycle, tracker, billAborted } = build();
    // The lifecycle keeps its own record of finished steps instead of reading
    // the SDK's live `steps` array (a finish-step still in the pipe is pushed
    // into that one after the abort).
    lifecycle.callbacks.onStepEnd(step(1) as never);
    tracker.onChunk({ type: "text-delta", text: "second step" });
    lifecycle.callbacks.onAbort();
    // Another step finishing after the abort must not leak into the bill.
    lifecycle.callbacks.onStepEnd(step(2) as never);
    tracker.reset();

    expect(billAborted).toHaveBeenCalledTimes(1);
    expect(billAborted).toHaveBeenCalledWith({
      steps: [step(1)],
      inFlightOutputText: "second step",
      atStepBoundary: false,
    });
  });

  it("normal billing is refused after the stop path settled", () => {
    const { lifecycle } = build();

    lifecycle.settleAborted();

    expect(lifecycle.beginFinish({ inputTokens: 10, outputTokens: 5 })).toBe(
      false
    );
  });

  it("the stop path is refused after normal billing claimed the turn", () => {
    const { lifecycle, billAborted } = build();

    expect(lifecycle.beginFinish({ inputTokens: 10, outputTokens: 5 })).toBe(
      true
    );
    lifecycle.settleAborted();

    expect(billAborted).not.toHaveBeenCalled();
  });

  describe("beginFinish after a stop", () => {
    const stopped = () => {
      const tracker = createInFlightStepTracker();
      const turnAbort = createTurnAbort();
      const billAborted = vi.fn(() => Promise.resolve());
      const lifecycle = createTurnLifecycle({
        turnAbort,
        tracker,
        settlement: createTurnSettlement(),
        billAborted,
        billErrored: () => Promise.resolve(),
        onOutcome: vi.fn(),
      });
      turnAbort.requestAbort();
      return { lifecycle, billAborted };
    };

    it("empty usage means the stop path bills the turn", () => {
      const { lifecycle, billAborted } = stopped();

      expect(lifecycle.beginFinish({})).toBe(false);
      expect(billAborted).toHaveBeenCalledTimes(1);
    });

    it("output tokens alone are real usage: the turn finished, bill it normally", () => {
      const { lifecycle, billAborted } = stopped();

      expect(lifecycle.beginFinish({ outputTokens: 7 })).toBe(true);
      expect(billAborted).not.toHaveBeenCalled();
    });

    it("input tokens alone are real usage too", () => {
      const { lifecycle, billAborted } = stopped();

      expect(lifecycle.beginFinish({ inputTokens: 7 })).toBe(true);
      expect(billAborted).not.toHaveBeenCalled();
    });
  });

  it("resolves the settlement even when billing throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const tracker = createInFlightStepTracker();
    const settlement = createTurnSettlement();
    const lifecycle = createTurnLifecycle({
      turnAbort: createTurnAbort(),
      tracker,
      settlement,
      billAborted: () => Promise.reject(new Error("db down")),
      billErrored: () => Promise.resolve(),
      onOutcome: vi.fn(),
    });

    lifecycle.settleAborted();

    await expect(settlement.promise).resolves.toBeUndefined();
  });

  describe("stream error without a stop", () => {
    it("bills the finished steps once when the stream ends", async () => {
      const { lifecycle, tracker, billErrored, onOutcome, settlement } =
        build();
      lifecycle.callbacks.onStepEnd(step(1) as never);
      tracker.onChunk({ type: "text-delta", text: "cut off" });

      lifecycle.onStreamError();
      // Nothing is billed before the stream ends: onFinish may still run.
      expect(billErrored).not.toHaveBeenCalled();
      // streamText's onError and consumeStream's onError can both fire.
      lifecycle.onStreamError();
      await lifecycle.streamEnded();

      expect(billErrored).toHaveBeenCalledTimes(1);
      // The step that failed is not part of the bill.
      expect(billErrored).toHaveBeenCalledWith({ steps: [step(1)] });
      expect(onOutcome).toHaveBeenCalledWith("errored");
      await expect(settlement.promise).resolves.toBeUndefined();
    });

    it("is not billed again when onFinish already billed the turn", async () => {
      const { lifecycle, billErrored, onOutcome } = build();

      lifecycle.onStreamError();
      expect(lifecycle.beginFinish({ inputTokens: 10, outputTokens: 5 })).toBe(
        true
      );
      lifecycle.completed();
      await lifecycle.streamEnded();

      expect(billErrored).not.toHaveBeenCalled();
      expect(onOutcome.mock.calls).toEqual([["errored"]]);
    });

    it("completed() reports errored after a stream error, else completed", () => {
      // Arrange
      const withError = build();
      const withoutError = build();

      // Act
      withError.lifecycle.onStreamError();
      withError.lifecycle.beginFinish({});
      withError.lifecycle.completed();
      withoutError.lifecycle.beginFinish({});
      withoutError.lifecycle.completed();

      // Assert
      expect(withError.onOutcome.mock.calls).toEqual([["errored"]]);
      expect(withoutError.onOutcome.mock.calls).toEqual([["completed"]]);
    });

    it("a stop wins over a stream error: aborted, and onEnd is refused", () => {
      const turnAbort = createTurnAbort();
      const onOutcome = vi.fn<(outcome: TurnOutcome) => void>();
      const lifecycle = createTurnLifecycle({
        turnAbort,
        tracker: createInFlightStepTracker(),
        settlement: createTurnSettlement(),
        billAborted: () => Promise.resolve(),
        billErrored: () => Promise.resolve(),
        onOutcome,
      });

      turnAbort.requestAbort();
      lifecycle.onStreamError();

      expect(lifecycle.beginFinish({})).toBe(false);
      expect(onOutcome.mock.calls).toEqual([["aborted"]]);
    });

    it("refuses the normal and stop paths once settled as errored", async () => {
      const { lifecycle, billAborted, billErrored } = build();

      lifecycle.onStreamError();
      await lifecycle.streamEnded();
      lifecycle.settleAborted();

      expect(lifecycle.beginFinish({ inputTokens: 10, outputTokens: 5 })).toBe(
        false
      );
      expect(billAborted).not.toHaveBeenCalled();
      expect(billErrored).toHaveBeenCalledTimes(1);
    });

    it("a stream that ends without an error is not billed as errored", async () => {
      const { lifecycle, billErrored } = build();

      await lifecycle.streamEnded();

      expect(billErrored).not.toHaveBeenCalled();
    });

    it("resolves the settlement even when billing throws", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
      const settlement = createTurnSettlement();
      const lifecycle = createTurnLifecycle({
        turnAbort: createTurnAbort(),
        tracker: createInFlightStepTracker(),
        settlement,
        billAborted: () => Promise.resolve(),
        billErrored: () => Promise.reject(new Error("db down")),
        onOutcome: vi.fn(),
      });

      lifecycle.onStreamError();
      await lifecycle.streamEnded();

      await expect(settlement.promise).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        "[chat-turn] errored settlement failed",
        expect.any(Error)
      );
    });
  });

  it("failed() resolves the settlement for a handler that threw", async () => {
    const { lifecycle, settlement } = build();

    lifecycle.failed();

    await expect(settlement.promise).resolves.toBeUndefined();
  });
});

describe("turn abort", () => {
  it("aborts immediately when no gate is closed, once", () => {
    const turnAbort = createTurnAbort();

    turnAbort.requestAbort();
    turnAbort.requestAbort();

    expect(turnAbort.signal.aborted).toBe(true);
  });

  it("holds the abort while the gate is closed and releases it on flush", () => {
    const turnAbort = createTurnAbort();
    let open = false;
    turnAbort.setAbortGate(() => open);

    turnAbort.requestAbort();
    turnAbort.flush();
    expect(turnAbort.signal.aborted).toBe(false);
    expect(turnAbort.requestedAt).toBeInstanceOf(Date);

    open = true;
    turnAbort.flush();
    expect(turnAbort.signal.aborted).toBe(true);
  });

  describe("deferral cap", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const closedGate = (options?: TurnAbortOptions) => {
      const turnAbort = createTurnAbort(options);
      turnAbort.setAbortGate(() => false);
      const forced = vi.fn();
      turnAbort.onForcedAbort(forced);
      vi.spyOn(console, "warn").mockImplementation(vi.fn());
      return { turnAbort, forced };
    };

    it("force-aborts DEFERRAL_CAP_MS after the stop request", () => {
      vi.useFakeTimers();
      const { turnAbort, forced } = closedGate({ startedAt: Date.now() });

      turnAbort.requestAbort();
      vi.advanceTimersByTime(DEFERRAL_CAP_MS - 1);
      expect(turnAbort.signal.aborted).toBe(false);
      vi.advanceTimersByTime(1);

      expect(turnAbort.signal.aborted).toBe(true);
      expect(forced).toHaveBeenCalledTimes(1);
    });

    it("never lands later than DEADLINE_MARGIN_MS before maxDuration", () => {
      vi.useFakeTimers();
      const startedAt = Date.now();
      const maxDurationMs = 300_000;
      // The turn has run for 240s: the deadline (270s) comes before the cap.
      vi.advanceTimersByTime(240_000);
      const { turnAbort } = closedGate({ startedAt, maxDurationMs });

      turnAbort.requestAbort();
      vi.advanceTimersByTime(maxDurationMs - DEADLINE_MARGIN_MS - 240_000);

      expect(turnAbort.signal.aborted).toBe(true);
    });

    it("forces at once when the deadline has already passed", () => {
      vi.useFakeTimers();
      const startedAt = Date.now();
      vi.advanceTimersByTime(280_000);
      const { turnAbort } = closedGate({ startedAt, maxDurationMs: 300_000 });

      turnAbort.requestAbort();
      vi.advanceTimersByTime(0);

      expect(turnAbort.signal.aborted).toBe(true);
    });

    it("waits for the deadline instead of the cap while a long tool runs", () => {
      vi.useFakeTimers();
      const startedAt = Date.now();
      const maxDurationMs = 300_000;
      let longTool = true;
      const { turnAbort, forced } = closedGate({ startedAt, maxDurationMs });
      turnAbort.setLongToolCheck(() => longTool);

      turnAbort.requestAbort();
      vi.advanceTimersByTime(DEFERRAL_CAP_MS * 2);
      expect(turnAbort.signal.aborted).toBe(false);

      vi.advanceTimersByTime(
        maxDurationMs - DEADLINE_MARGIN_MS - DEFERRAL_CAP_MS * 2 - 1
      );
      expect(turnAbort.signal.aborted).toBe(false);
      vi.advanceTimersByTime(1);

      expect(turnAbort.signal.aborted).toBe(true);
      expect(forced).toHaveBeenCalledTimes(1);
      longTool = false;
    });

    it("re-checks at the cap: a long tool that started later still defers the force", () => {
      vi.useFakeTimers();
      const startedAt = Date.now();
      const maxDurationMs = 300_000;
      let longTool = false;
      const { turnAbort } = closedGate({ startedAt, maxDurationMs });
      turnAbort.setLongToolCheck(() => longTool);

      turnAbort.requestAbort();
      longTool = true;
      vi.advanceTimersByTime(DEFERRAL_CAP_MS + 1);

      expect(turnAbort.signal.aborted).toBe(false);
      vi.advanceTimersByTime(maxDurationMs);
      expect(turnAbort.signal.aborted).toBe(true);
    });

    it("other tools keep the short cap", () => {
      vi.useFakeTimers();
      const { turnAbort } = closedGate({
        startedAt: Date.now(),
        maxDurationMs: 300_000,
      });
      turnAbort.setLongToolCheck(() => false);

      turnAbort.requestAbort();
      vi.advanceTimersByTime(DEFERRAL_CAP_MS);

      expect(turnAbort.signal.aborted).toBe(true);
    });

    it("does not force once the gate opened and the abort ran", () => {
      vi.useFakeTimers();
      const turnAbort = createTurnAbort();
      let open = false;
      turnAbort.setAbortGate(() => open);
      const forced = vi.fn();
      turnAbort.onForcedAbort(forced);

      turnAbort.requestAbort();
      open = true;
      turnAbort.flush();
      vi.advanceTimersByTime(DEFERRAL_CAP_MS * 2);

      expect(turnAbort.signal.aborted).toBe(true);
      expect(forced).not.toHaveBeenCalled();
    });

    it("dispose cancels the timer", () => {
      vi.useFakeTimers();
      const { turnAbort, forced } = closedGate();

      turnAbort.requestAbort();
      turnAbort.dispose();
      vi.advanceTimersByTime(DEFERRAL_CAP_MS * 2);

      expect(turnAbort.signal.aborted).toBe(false);
      expect(forced).not.toHaveBeenCalled();
    });

    it("no timer when the abort is not deferred", () => {
      vi.useFakeTimers();
      const turnAbort = createTurnAbort();

      turnAbort.requestAbort();

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("flush without a requested stop does nothing", () => {
    const turnAbort = createTurnAbort();

    turnAbort.flush();

    expect(turnAbort.signal.aborted).toBe(false);
    expect(turnAbort.requestedAt).toBeUndefined();
  });
});

describe("waitForSettlement", () => {
  it("returns when the settlement resolves", async () => {
    const settlement = createTurnSettlement();
    const waiting = waitForSettlement(settlement, 15_000);

    settlement.resolve();

    await expect(waiting).resolves.toBe(true);
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    const settlement = createTurnSettlement();
    let result: boolean | undefined;
    const waiting = waitForSettlement(settlement, 15_000).then((settled) => {
      result = settled;
    });

    await vi.advanceTimersByTimeAsync(14_999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    await waiting;

    // Timed out: the caller learns billing is still running.
    expect(result).toBe(false);
  });
});

describe("which chunks reach the tracker and the watchdog", () => {
  it("a stop requested right after a tool-error chunk waits for the end of the step", async () => {
    // Arrange: the stop is requested after the lifecycle has seen `tool-error`.
    const broken = tool({
      description: "broken tool",
      inputSchema: z.object({}),
      execute: (): Promise<string> => Promise.reject(new Error("tool failed")),
    });
    const ref: { h?: Harness } = {};
    const h = setup({
      tools: { broken },
      afterLifecycleChunk: (chunk) => {
        if (chunk.type === "tool-error") {
          ref.h?.turnAbort.requestAbort();
        }
      },
    });
    ref.h = h;

    // Act
    await h.push(
      textStart(),
      textDelta("Trying"),
      { type: "tool-call", toolCallId: "e", toolName: "broken", input: "{}" },
      toolCallsFinish
    );
    await h.finished();

    // Assert: the finished step is billed, not an estimate for a running one
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    const billed = h.billAborted.mock.calls[0]?.[0];
    expect(billed?.atStepBoundary).toBe(true);
    expect(billed?.steps).toHaveLength(1);
  });

  it("a stop right after the turn's final finish part bills no estimated step", async () => {
    // Arrange: the step limit ends the loop after a `tool-calls` step, and the
    // stop lands when the stream's final `finish` part has been reported but
    // the stream is not closed yet (SDK 7 checks `aborted` before `done`).
    const instant = tool({
      description: "instant tool",
      inputSchema: z.object({}),
      execute: (): Promise<string> => Promise.resolve("ok"),
    });
    const ref: { h?: Harness } = {};
    const h = setup({
      tools: { instant },
      stepLimit: 1,
      afterLifecycleChunk: (chunk) => {
        if (chunk.type === "finish") {
          ref.h?.turnAbort.requestAbort();
        }
      },
    });
    ref.h = h;

    // Act
    await h.push(
      textStart(),
      textDelta("Calling"),
      { type: "tool-call", toolCallId: "i", toolName: "instant", input: "{}" },
      toolCallsFinish
    );
    await h.finished();

    // Assert: the SDK took the abort path (not `onEnd`); the turn is billed
    // once, for its one finished step, with nothing running to estimate
    expect(h.billCompleted).not.toHaveBeenCalled();
    expect(h.billAborted).toHaveBeenCalledTimes(1);
    const billed = h.billAborted.mock.calls[0]?.[0];
    expect(billed?.steps).toHaveLength(1);
    expect(billed?.inFlightOutputText).toBe("");
    expect(billed?.atStepBoundary).toBe(true);
    expect(h.outcomes).toEqual(["aborted"]);
  });

  it("only the SDK 6 chunk types are passed on in a plain text turn", async () => {
    // Arrange
    const trackerTypes: string[] = [];
    const watchdogTypes: string[] = [];
    const realTracker = createInFlightStepTracker();
    const recordingTracker: typeof realTracker = {
      ...realTracker,
      onChunk: (chunk) => {
        trackerTypes.push(chunk.type);
        realTracker.onChunk(chunk);
      },
    };
    const allTypes: string[] = [];
    const h = setup({
      tracker: recordingTracker,
      watchdog: {
        noteChunk: (chunk) => watchdogTypes.push(chunk.type),
        noteStepFinished: vi.fn(),
      },
      afterLifecycleChunk: (chunk) => allTypes.push(chunk.type),
    });

    // Act
    await h.push(textStart(), textDelta("Done"), stopFinish);
    await h.finished();

    // Assert: the SDK did report more types than were passed on
    expect(allTypes.some((type) => !ON_CHUNK_FORWARDED_TYPES.has(type))).toBe(
      true
    );
    expect(trackerTypes).toEqual(["text-delta"]);
    expect(watchdogTypes).toEqual(["text-delta"]);
    for (const type of [...trackerTypes, ...watchdogTypes]) {
      expect(ON_CHUNK_FORWARDED_TYPES.has(type)).toBe(true);
    }
  });
});
