import type { ResumableStreamContext } from "resumable-stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createTurnStream,
  RESUMABLE_STREAM_START_TIMEOUT_MS,
} from "../resumable-turn-stream";

type MakeStream = () => ReadableStream<string>;

const LOG_CONTEXT = { chatId: "chat-1", turnId: "turn-1" };

const streamOf = (text: string): ReadableStream<string> =>
  new ReadableStream<string>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });

const readAll = async (stream: ReadableStream<string>): Promise<string> => {
  const reader = stream.getReader();
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      return text;
    }
    text += value;
  }
};

/** A context whose `createNewResumableStream` is driven by the test. */
const buildContext = (
  create: (makeStream: MakeStream) => Promise<ReadableStream<string> | null>
): ResumableStreamContext => {
  const context: ResumableStreamContext = {
    createNewResumableStream: vi.fn((_id: string, makeStream: MakeStream) =>
      create(makeStream)
    ),
    resumableStream: vi.fn(),
    resumeExistingStream: vi.fn(),
    hasExistingStream: vi.fn(),
  };
  return context;
};

describe("createTurnStream", () => {
  const onFallback = vi.fn();

  beforeEach(() => {
    onFallback.mockReset();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns the library's stream as resumable when it answers in time", async () => {
    // Arrange
    const makeStream = vi.fn(() => streamOf("turn"));
    const context = buildContext(async (libraryMakeStream) =>
      libraryMakeStream()
    );

    // Act
    const result = await createTurnStream({
      streamContext: context,
      streamId: "s1",
      makeStream,
      logContext: LOG_CONTEXT,
      onFallback,
    });

    // Assert
    expect(result.isResumable).toBe(true);
    expect(await readAll(result.stream)).toBe("turn");
    expect(makeStream).toHaveBeenCalledTimes(1);
    expect(onFallback).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("streams bare after the timeout and runs the turn once when the library never answers", async () => {
    // Arrange
    const makeStream = vi.fn(() => streamOf("bare"));
    let libraryMakeStream: MakeStream | undefined;
    const context = buildContext((captured) => {
      libraryMakeStream = captured;
      return new Promise<ReadableStream<string> | null>(() => {
        // never settles
      });
    });

    // Act
    const pending = createTurnStream({
      streamContext: context,
      streamId: "s1",
      makeStream,
      logContext: LOG_CONTEXT,
      onFallback,
    });
    await vi.advanceTimersByTimeAsync(RESUMABLE_STREAM_START_TIMEOUT_MS);
    const result = await pending;
    // The library wakes up minutes later and asks for the stream.
    const lateStream = libraryMakeStream?.();

    // Assert
    expect(result.isResumable).toBe(false);
    expect(await readAll(result.stream)).toBe("bare");
    expect(lateStream && (await readAll(lateStream))).toBe("");
    expect(makeStream).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(onFallback.mock.invocationCallOrder[0]).toBeLessThan(
      makeStream.mock.invocationCallOrder[0]
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-stream] resumable stream unavailable, streaming without resume",
      { ...LOG_CONTEXT, reason: "timeout" },
      undefined
    );
  });

  it("streams bare when the library rejects before the timeout", async () => {
    // Arrange
    const failure = new Error("offline");
    const makeStream = vi.fn(() => streamOf("bare"));
    const context = buildContext(() => Promise.reject(failure));

    // Act
    const result = await createTurnStream({
      streamContext: context,
      streamId: "s1",
      makeStream,
      logContext: LOG_CONTEXT,
      onFallback,
    });

    // Assert
    expect(result.isResumable).toBe(false);
    expect(makeStream).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-stream] resumable stream unavailable, streaming without resume",
      { ...LOG_CONTEXT, reason: "error" },
      failure
    );
  });

  it("logs a late rejection after the fallback and raises no unhandled rejection", async () => {
    // Arrange
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const lateFailure = new Error("after() outside a request scope");
    let rejectLibrary: (error: Error) => void = () => {
      // replaced below
    };
    const context = buildContext(
      () =>
        new Promise<ReadableStream<string> | null>((_resolve, reject) => {
          rejectLibrary = reject;
        })
    );

    try {
      // Act
      const pending = createTurnStream({
        streamContext: context,
        streamId: "s1",
        makeStream: () => streamOf("bare"),
        logContext: LOG_CONTEXT,
        onFallback,
      });
      await vi.advanceTimersByTimeAsync(RESUMABLE_STREAM_START_TIMEOUT_MS);
      await pending;
      rejectLibrary(lateFailure);
      await vi.advanceTimersByTimeAsync(10);
      await new Promise<void>((resolve) => setImmediate(resolve));

      // Assert
      expect(unhandled).not.toHaveBeenCalled();
      expect(console.warn).toHaveBeenCalledWith(
        "[chat-stream] resumable stream failed after the fallback",
        LOG_CONTEXT,
        lateFailure
      );
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("keeps the library as the owner when it started the turn just before the timeout", async () => {
    // Arrange
    const makeStream = vi.fn(() => streamOf("turn"));
    const context = buildContext(
      (libraryMakeStream) =>
        new Promise<ReadableStream<string> | null>((resolve) => {
          const stream = libraryMakeStream();
          setTimeout(
            () => resolve(stream),
            RESUMABLE_STREAM_START_TIMEOUT_MS + 100
          );
        })
    );

    // Act
    const pending = createTurnStream({
      streamContext: context,
      streamId: "s1",
      makeStream,
      logContext: LOG_CONTEXT,
      onFallback,
    });
    await vi.advanceTimersByTimeAsync(RESUMABLE_STREAM_START_TIMEOUT_MS + 200);
    const result = await pending;

    // Assert
    expect(result.isResumable).toBe(true);
    expect(await readAll(result.stream)).toBe("turn");
    expect(makeStream).toHaveBeenCalledTimes(1);
    expect(onFallback).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });
});
