import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { describeChatError } from "@/components/chat-error-view";
import {
  decideReconnect,
  NO_TURN_END_MARKS,
} from "@/components/chat-reconnect";
import {
  LATE_TIMER_GRACE_MS,
  STREAM_LIVENESS_ERROR_NAME,
  STREAM_LIVENESS_TIMEOUT_MS,
  toNeutralReadError,
  watchStreamLiveness,
  withStreamLiveness,
} from "@/components/chat-stream-liveness";

const encoder = new TextEncoder();
const KEEPALIVE_LINE =
  'data: {"type":"data-keepalive","data":{},"transient":true}\n\n';

type Feed = {
  stream: ReadableStream<Uint8Array>;
  push: (chunk: string | Uint8Array) => void;
  close: () => void;
  fail: (error: Error) => void;
  getCancelCount: () => number;
};

const createFeed = (): Feed => {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelCount = 0;
  const stream = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
    },
    cancel() {
      cancelCount += 1;
    },
  });
  return {
    stream,
    push: (chunk) =>
      controller.enqueue(
        typeof chunk === "string" ? encoder.encode(chunk) : chunk
      ),
    close: () => controller.close(),
    fail: (error) => controller.error(error),
    getCancelCount: () => cancelCount,
  };
};

type Outcome = { chunks: Uint8Array[]; error: unknown; isDone: boolean };

/** Reads the whole watched stream in the background. */
const drain = (stream: ReadableStream<Uint8Array>): Outcome => {
  const outcome: Outcome = { chunks: [], error: undefined, isDone: false };
  const reader = stream.getReader();
  const loop = async (): Promise<void> => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          outcome.isDone = true;
          return;
        }
        outcome.chunks.push(value);
      }
    } catch (error: unknown) {
      outcome.error = error;
    }
  };
  loop();
  return outcome;
};

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Two live keep-alives 15 s apart: the watchdog is armed after this. */
const arm = async (feed: Pick<Feed, "push">): Promise<void> => {
  feed.push(KEEPALIVE_LINE);
  await advance(15_000);
  feed.push(KEEPALIVE_LINE);
  await advance(0);
};

describe("watchStreamLiveness", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does nothing before a keep-alive has arrived", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const outcome = drain(watchStreamLiveness(feed.stream, { onLost }));

    feed.push("data: hello\n\n");
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
    expect(outcome.error).toBeUndefined();
    expect(outcome.isDone).toBe(false);
  });

  it("arms on two live keep-alives and fires after the silence", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const outcome = drain(watchStreamLiveness(feed.stream, { onLost }));

    await arm(feed);
    await advance(STREAM_LIVENESS_TIMEOUT_MS - 1);
    expect(onLost).not.toHaveBeenCalled();
    await advance(1);

    expect(onLost).toHaveBeenCalledTimes(1);
    expect(outcome.error).toBeInstanceOf(TypeError);
    expect((outcome.error as Error).name).toBe(STREAM_LIVENESS_ERROR_NAME);
    expect(feed.getCancelCount()).toBe(1);
    await advance(10 * 60_000);
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("arms on a marker split across two chunks", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    drain(watchStreamLiveness(feed.stream, { onLost }));

    feed.push(KEEPALIVE_LINE);
    await advance(15_000);
    feed.push('data: {"type":"data-keep');
    await advance(1);
    feed.push('alive","data":{},"transient":true}\n\n');
    await advance(STREAM_LIVENESS_TIMEOUT_MS);

    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("is reset by a chunk that arrives just before the deadline", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    drain(watchStreamLiveness(feed.stream, { onLost }));

    await arm(feed);
    await advance(44_000);
    feed.push("data: text\n\n");
    await advance(44_000);
    expect(onLost).not.toHaveBeenCalled();
    await advance(1000);

    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("does not arm on one keep-alive", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    drain(watchStreamLiveness(feed.stream, { onLost }));

    feed.push(KEEPALIVE_LINE);
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
  });

  it("does not arm on a replay burst followed by live bytes", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    drain(watchStreamLiveness(feed.stream, { onLost }));

    for (let index = 0; index < 4; index += 1) {
      feed.push(KEEPALIVE_LINE);
      await advance(5);
    }
    feed.push("data: live\n\n");
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
  });

  it("does not arm on a block flush (two keep-alives in one read)", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    drain(watchStreamLiveness(feed.stream, { onLost }));

    feed.push(KEEPALIVE_LINE);
    await advance(15_000);
    feed.push(KEEPALIVE_LINE + KEEPALIVE_LINE);
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
  });

  it("does not arm on keep-alives too far apart", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    drain(watchStreamLiveness(feed.stream, { onLost }));

    feed.push(KEEPALIVE_LINE);
    await advance(31_000);
    feed.push(KEEPALIVE_LINE);
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
  });

  it("does not arm on the marker inside a text delta", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const delta = JSON.stringify({
      type: "text-delta",
      delta: 'say "type":"data-keepalive" please',
    });

    drain(watchStreamLiveness(feed.stream, { onLost }));
    feed.push(`data: ${delta}\n\n`);
    await advance(15_000);
    feed.push(`data: ${delta}\n\n`);
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
  });

  it("waits a grace after a late timer and does not fire when a byte arrives", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    let clockOffset = 0;
    drain(
      watchStreamLiveness(feed.stream, {
        onLost,
        now: () => Date.now() + clockOffset,
      })
    );
    await arm(feed);

    // The tab slept: the timer runs 60 s after it was set.
    clockOffset = 60_000;
    await advance(STREAM_LIVENESS_TIMEOUT_MS);
    expect(onLost).not.toHaveBeenCalled();
    feed.push("data: late\n\n");
    await advance(LATE_TIMER_GRACE_MS * 2);

    expect(onLost).not.toHaveBeenCalled();
  });

  it("fires after the grace when a late timer is followed by silence", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    let clockOffset = 0;
    drain(
      watchStreamLiveness(feed.stream, {
        onLost,
        now: () => Date.now() + clockOffset,
      })
    );
    await arm(feed);

    clockOffset = 60_000;
    await advance(STREAM_LIVENESS_TIMEOUT_MS);
    expect(onLost).not.toHaveBeenCalled();
    await advance(LATE_TIMER_GRACE_MS);

    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("never fires after the stream closed", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const outcome = drain(watchStreamLiveness(feed.stream, { onLost }));

    await arm(feed);
    feed.close();
    await advance(10 * 60_000);

    expect(outcome.isDone).toBe(true);
    expect(onLost).not.toHaveBeenCalled();
  });

  it("never fires after the stream errored, and passes the error on", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const outcome = drain(watchStreamLiveness(feed.stream, { onLost }));
    const failure = new Error("boom");

    await arm(feed);
    feed.fail(failure);
    await advance(10 * 60_000);

    expect(outcome.error).toBe(failure);
    expect(onLost).not.toHaveBeenCalled();
  });

  it("never fires after a cancel and cancels the source", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const watched = watchStreamLiveness(feed.stream, { onLost });
    const reader = watched.getReader();

    feed.push(KEEPALIVE_LINE);
    await reader.read();
    await advance(15_000);
    feed.push(KEEPALIVE_LINE);
    await reader.read();
    const pendingRead = reader.read();
    await advance(1000);
    await reader.cancel();
    await pendingRead;
    await advance(10 * 60_000);

    expect(onLost).not.toHaveBeenCalled();
    expect(feed.getCancelCount()).toBe(1);
  });

  it("does not run the timer while the consumer is not reading", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const reader = watchStreamLiveness(feed.stream, { onLost }).getReader();

    feed.push(KEEPALIVE_LINE);
    await reader.read();
    await advance(15_000);
    feed.push(KEEPALIVE_LINE);
    await reader.read();
    feed.push("data: text\n\n");
    await advance(10 * 60_000);
    expect(onLost).not.toHaveBeenCalled();
    await reader.read();
  });

  it("passes chunks through byte-identical and in order", async () => {
    const feed = createFeed();
    const outcome = drain(
      watchStreamLiveness(feed.stream, { onLost: vi.fn() })
    );
    const chunks = [
      encoder.encode("data: one\n\n"),
      encoder.encode(KEEPALIVE_LINE),
      encoder.encode("data: three\n\n"),
    ];

    for (const chunk of chunks) {
      feed.push(chunk);
    }
    feed.close();
    await advance(0);

    expect(outcome.chunks).toEqual(chunks);
  });

  it("keeps bytes and the scan intact when a character is split", async () => {
    const feed = createFeed();
    const onLost = vi.fn();
    const outcome = drain(watchStreamLiveness(feed.stream, { onLost }));
    const bytes = encoder.encode(`data: привет\n\n${KEEPALIVE_LINE}`);
    const splitAt = encoder.encode("data: пр").length - 1;
    const first = bytes.slice(0, splitAt);
    const second = bytes.slice(splitAt);

    feed.push(KEEPALIVE_LINE);
    await advance(15_000);
    feed.push(first);
    feed.push(second);
    await advance(STREAM_LIVENESS_TIMEOUT_MS);

    expect(outcome.chunks.slice(1)).toEqual([first, second]);
    expect(onLost).toHaveBeenCalledTimes(1);
  });
});

describe("withStreamLiveness", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const streamResponse = (feed: Feed): Response =>
    new Response(feed.stream, {
      status: 200,
      headers: { "content-type": "text/event-stream", "x-test": "kept" },
    });

  it("aborts the underlying fetch when the connection is lost", async () => {
    const feed = createFeed();
    let seenSignal: AbortSignal | null | undefined;
    const baseFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      seenSignal = init?.signal;
      return Promise.resolve(streamResponse(feed));
    });
    const response = await withStreamLiveness(baseFetch)("/api/chat", {
      method: "POST",
    });
    const outcome = drain(response.body as ReadableStream<Uint8Array>);

    await arm(feed);
    await advance(STREAM_LIVENESS_TIMEOUT_MS);

    expect(seenSignal?.aborted).toBe(true);
    expect(outcome.error).toBeInstanceOf(TypeError);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-test")).toBe("kept");
  });

  it("forwards the caller's abort to the underlying fetch", async () => {
    const feed = createFeed();
    let seenSignal: AbortSignal | null | undefined;
    const baseFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      seenSignal = init?.signal;
      return Promise.resolve(streamResponse(feed));
    });
    const callerController = new AbortController();

    await withStreamLiveness(baseFetch)("/api/chat", {
      signal: callerController.signal,
    });
    callerController.abort();

    expect(seenSignal?.aborted).toBe(true);
  });

  it("a resumed GET stopped by the user ends with an AbortError, not lost", async () => {
    // Composed as fetchWithResumeAbort does: the stop controller's signal is
    // the init signal of the wrapped fetch (the real hook is not run here).
    let bodyController!: ReadableStreamDefaultController<Uint8Array>;
    const baseFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(streamController) {
          bodyController = streamController;
          init?.signal?.addEventListener("abort", () =>
            streamController.error(new DOMException("aborted", "AbortError"))
          );
        },
      });
      return Promise.resolve(
        new Response(body, { headers: { "content-type": "text/event-stream" } })
      );
    });
    const stopController = new AbortController();
    const response = await withStreamLiveness(baseFetch)("/api/chat/1/stream", {
      signal: stopController.signal,
    });
    const outcome = drain(response.body as ReadableStream<Uint8Array>);

    await arm({
      push: (chunk) => bodyController.enqueue(encoder.encode(String(chunk))),
    });
    stopController.abort();
    await advance(10 * 60_000);

    expect((outcome.error as Error).name).toBe("AbortError");
    expect(outcome.error).not.toBeInstanceOf(TypeError);
  });

  it("aborts at once when the caller's signal is already aborted", async () => {
    let seenSignal: AbortSignal | null | undefined;
    const baseFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      seenSignal = init?.signal;
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    const callerController = new AbortController();
    callerController.abort();

    await withStreamLiveness(baseFetch)("/api/x", {
      signal: callerController.signal,
    });

    expect(seenSignal?.aborted).toBe(true);
  });

  it("releases the caller's signal listener when the fetch rejects", async () => {
    const callerController = new AbortController();
    const removeSpy = vi.spyOn(callerController.signal, "removeEventListener");
    const addSpy = vi.spyOn(callerController.signal, "addEventListener");
    const failure = new TypeError("Failed to fetch");
    const baseFetch = vi.fn(() => Promise.reject(failure));

    await expect(
      withStreamLiveness(baseFetch)("/api/x", {
        signal: callerController.signal,
      })
    ).rejects.toMatchObject({ cause: failure });

    expect(addSpy).toHaveBeenCalledTimes(1);
    // A cleanup signal removes the listener without a removeEventListener call.
    const listenerOptions = addSpy.mock
      .calls[0]?.[2] as AddEventListenerOptions;
    expect(listenerOptions.signal?.aborted).toBe(true);
    removeSpy.mockRestore();
  });

  it("releases the caller's signal listener when the body ends", async () => {
    const feed = createFeed();
    const callerController = new AbortController();
    const addSpy = vi.spyOn(callerController.signal, "addEventListener");
    const baseFetch = vi.fn(() => Promise.resolve(streamResponse(feed)));
    const response = await withStreamLiveness(baseFetch)("/api/chat", {
      signal: callerController.signal,
    });
    const outcome = drain(response.body as ReadableStream<Uint8Array>);

    feed.close();
    await advance(0);

    const listenerOptions = addSpy.mock
      .calls[0]?.[2] as AddEventListenerOptions;
    expect(outcome.isDone).toBe(true);
    expect(listenerOptions.signal?.aborted).toBe(true);
  });

  it("returns a non-stream 200 untouched", async () => {
    const textResponse = new Response("hello", {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
    const baseFetch = vi.fn(() => Promise.resolve(textResponse));

    const response = await withStreamLiveness(baseFetch)("/api/x");

    expect(response).toBe(textResponse);
  });

  it("returns a JSON error response untouched", async () => {
    const jsonResponse = new Response("{}", {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    const baseFetch = vi.fn(() => Promise.resolve(jsonResponse));

    const response = await withStreamLiveness(baseFetch)("/api/x");

    expect(response).toBe(jsonResponse);
  });

  it("returns a 204 untouched", async () => {
    const emptyResponse = new Response(null, { status: 204 });
    const baseFetch = vi.fn(() => Promise.resolve(emptyResponse));

    const response = await withStreamLiveness(baseFetch)("/api/x");

    expect(response).toBe(emptyResponse);
  });
});

describe("the error a lost connection raises", () => {
  it("is a connection_lost the reconnect loop reconnects on, named in the log", async () => {
    vi.useFakeTimers();
    const feed = createFeed();
    const outcome = drain(
      watchStreamLiveness(feed.stream, { onLost: vi.fn() })
    );
    await arm(feed);
    await advance(STREAM_LIVENESS_TIMEOUT_MS);
    vi.useRealTimers();

    const view = describeChatError(outcome.error, { hasStreamStarted: true });

    expect(view.kind).toBe("connection_lost");
    expect(
      decideReconnect({
        errorKind: view.kind,
        isAbort: false,
        finishReason: undefined,
        turnEnd: NO_TURN_END_MARKS,
      })
    ).toBe(true);
    expect(view.logContext).toMatchObject({ name: STREAM_LIVENESS_ERROR_NAME });
  });
});

const FETCH_WORDING = /fetch/i;
const NETWORK_WORDING = /network/i;

describe("a read error the SDK must not take for a disconnect", () => {
  const describeNeutral = (
    error: unknown
  ): {
    isTypeError: boolean;
    name: string;
    hasFetchWording: boolean;
    hasNetworkWording: boolean;
    cause: unknown;
  } => {
    const wrapped = error as TypeError;
    return {
      isTypeError: error instanceof TypeError,
      name: wrapped.name,
      hasFetchWording: FETCH_WORDING.test(wrapped.message),
      hasNetworkWording: NETWORK_WORDING.test(wrapped.message),
      cause: wrapped.cause,
    };
  };

  it("wraps a TypeError from the body and still reads as connection_lost", async () => {
    const feed = createFeed();
    const original = new TypeError("network error");
    const outcome = drain(
      watchStreamLiveness(feed.stream, { onLost: vi.fn() })
    );

    feed.push("data: hello\n\n");
    await Promise.resolve();
    feed.fail(original);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(describeNeutral(outcome.error)).toEqual({
      isTypeError: true,
      name: "TypeError",
      hasFetchWording: false,
      hasNetworkWording: false,
      cause: original,
    });
    expect(
      describeChatError(outcome.error, { hasStreamStarted: true }).kind
    ).toBe("connection_lost");
  });

  it("wraps a TypeError from the fetch and still reads as network", async () => {
    const original = new TypeError("Failed to fetch");
    const baseFetch = vi.fn(() => Promise.reject(original));

    const error = await withStreamLiveness(baseFetch)("/api/x").catch(
      (caught: unknown) => caught
    );

    expect(describeNeutral(error)).toEqual({
      isTypeError: true,
      name: "TypeError",
      hasFetchWording: false,
      hasNetworkWording: false,
      cause: original,
    });
    expect(describeChatError(error, { hasStreamStarted: false }).kind).toBe(
      "network"
    );
  });

  it("passes an AbortError from the body through as the same object", async () => {
    const feed = createFeed();
    const abortError = new DOMException("x", "AbortError");
    const outcome = drain(
      watchStreamLiveness(feed.stream, { onLost: vi.fn() })
    );

    feed.fail(abortError);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(outcome.error).toBe(abortError);
  });

  it("passes an AbortError from the fetch through as the same object", async () => {
    const abortError = new DOMException("x", "AbortError");
    const baseFetch = vi.fn(() => Promise.reject(abortError));

    const error = await withStreamLiveness(baseFetch)("/api/x").catch(
      (caught: unknown) => caught
    );

    expect(error).toBe(abortError);
  });

  it("returns anything that is not a TypeError unchanged", () => {
    const plainError = new Error("boom");

    expect(toNeutralReadError(plainError)).toBe(plainError);
    expect(toNeutralReadError("text")).toBe("text");
  });
});
