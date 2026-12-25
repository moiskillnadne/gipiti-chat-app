import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VoiceSessionDto } from "@/client/shared/api/voice-session";
import type { AudioCapture } from "@/components/composer/voice/voice-audio-capture";
import { VoiceDictationError } from "@/components/composer/voice/voice-dictation-error";
import {
  FALLBACK_RETRY_DELAY_MS,
  FALLBACK_SAMPLE_RATE_HZ,
  FALLBACK_TIMEOUT_MS,
} from "@/components/composer/voice/voice-fallback";
import {
  beginVoiceRunFinalization,
  cancelVoiceRun,
  createVoiceRun,
  type VoiceRun,
} from "@/components/composer/voice/voice-run";
import {
  executeVoiceRun,
  type VoiceRunCallbacks,
} from "@/components/composer/voice/voice-run-executor";

const mocks = vi.hoisted(() => ({
  startVoiceSession: vi.fn(),
  finishVoiceSession: vi.fn(),
  finishVoiceSessionOnPageHide: vi.fn(),
  transcribeVoiceRecording: vi.fn(),
  startAudioCapture: vi.fn(),
  consumeTranscriptionStream: vi.fn(),
}));

vi.mock("@/client/shared/api/voice-session", () => ({
  startVoiceSession: mocks.startVoiceSession,
  finishVoiceSession: mocks.finishVoiceSession,
  finishVoiceSessionOnPageHide: mocks.finishVoiceSessionOnPageHide,
  transcribeVoiceRecording: mocks.transcribeVoiceRecording,
}));
vi.mock("@/components/composer/voice/voice-audio-capture", () => ({
  startAudioCapture: mocks.startAudioCapture,
}));
vi.mock("@/components/composer/voice/voice-stream", () => ({
  consumeTranscriptionStream: mocks.consumeTranscriptionStream,
}));
vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

type StreamOptions = {
  abortSignal: AbortSignal;
  onOpen: () => void;
};

type Deferred<Value> = {
  promise: Promise<Value>;
  resolve: (value: Value) => void;
};

const createDeferred = <Value>(): Deferred<Value> => {
  const holder = {} as Deferred<Value>;
  holder.promise = new Promise<Value>((resolve) => {
    holder.resolve = resolve;
  });

  return holder;
};

const makeSession = (id: string): VoiceSessionDto =>
  ({
    id,
    token: `token-${id}`,
    model: "model",
    sampleRateHz: 24_000,
    maxDurationSeconds: 120,
  }) as VoiceSessionDto;

/** Half a second of audio at the fallback's rate. */
const HALF_SECOND_BYTES = FALLBACK_SAMPLE_RATE_HZ;

const makeCapture = (pcmBytes = HALF_SECOND_BYTES): AudioCapture => ({
  getRecording: vi.fn(() => ({
    pcm: new Uint8Array(pcmBytes),
    sampleRateHz: FALLBACK_SAMPLE_RATE_HZ,
  })),
  openStream: vi.fn(() => new ReadableStream<Uint8Array>()),
  markStreamOpened: vi.fn(),
  finishStream: vi.fn(() => Promise.resolve()),
  release: vi.fn(),
});

const makeRun = (): VoiceRun =>
  createVoiceRun({
    state: "running",
    close: vi.fn(),
  } as unknown as AudioContext);

const makeCallbacks = (): VoiceRunCallbacks => ({
  onLevel: vi.fn(),
  onCaptureEnded: vi.fn(),
  onSessionStarted: vi.fn(),
  onStreamOpened: vi.fn(),
  onTranscriptEvent: vi.fn(),
  onOffline: vi.fn(),
});

/** A stream that never opens: the socket fails before the first part. */
const failBeforeOpen = () =>
  mocks.consumeTranscriptionStream.mockRejectedValueOnce(new TypeError("net"));

/** A stream that opens at once and ends when its signal is aborted. */
const openThenWaitForAbort = () =>
  mocks.consumeTranscriptionStream.mockImplementationOnce(
    ({ abortSignal, onOpen }: StreamOptions) =>
      new Promise<void>((_resolve, reject) => {
        onOpen();
        abortSignal.addEventListener("abort", () =>
          reject(new Error("aborted"))
        );
      })
  );

describe("executeVoiceRun", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.finishVoiceSession.mockResolvedValue({});
    mocks.transcribeVoiceRecording.mockResolvedValue({ text: "весь текст" });
    mocks.startAudioCapture.mockResolvedValue(makeCapture());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries once with a new session when the socket never opened", async () => {
    mocks.startVoiceSession
      .mockResolvedValueOnce(makeSession("first"))
      .mockResolvedValueOnce(makeSession("second"));
    failBeforeOpen();
    mocks.consumeTranscriptionStream.mockResolvedValueOnce(undefined);
    const run = makeRun();

    const failure = await executeVoiceRun(run, makeCallbacks());

    expect(failure).toBeNull();
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(2);
    expect(mocks.finishVoiceSession).toHaveBeenCalledTimes(1);
    expect(mocks.finishVoiceSession).toHaveBeenCalledWith("first", 0);
    // Given back only once there was another session.
    expect(
      mocks.finishVoiceSession.mock.invocationCallOrder[0]
    ).toBeGreaterThan(mocks.startVoiceSession.mock.invocationCallOrder[1]);
    expect(run.attempts).toBe(2);
    expect(run.retriedAfter).toBe("connect");
    expect(run.model).toBe("model");
  });

  it("hands the whole session, with its gateway front, to the stream", async () => {
    mocks.startVoiceSession.mockResolvedValueOnce({
      ...makeSession("first"),
      gatewayBaseUrl: "https://front.test/_ai-gateway/v4/ai",
    });
    mocks.consumeTranscriptionStream.mockResolvedValueOnce(undefined);

    await executeVoiceRun(makeRun(), makeCallbacks());

    expect(mocks.consumeTranscriptionStream).toHaveBeenCalledWith(
      expect.objectContaining({
        session: expect.objectContaining({
          gatewayBaseUrl: "https://front.test/_ai-gateway/v4/ai",
        }),
      })
    );
  });

  it("reports the failure of the last attempt and gives the first session back", async () => {
    mocks.startVoiceSession
      .mockResolvedValueOnce(makeSession("first"))
      .mockResolvedValueOnce(makeSession("second"));
    failBeforeOpen();
    failBeforeOpen();
    mocks.transcribeVoiceRecording.mockRejectedValue(new Error("502"));
    const run = makeRun();
    const callbacks = makeCallbacks();
    vi.mocked(callbacks.onOffline).mockImplementation(() =>
      beginVoiceRunFinalization(run)
    );

    const failure = await executeVoiceRun(run, callbacks);

    expect(run.attempts).toBe(2);
    expect(failure).toBeInstanceOf(VoiceDictationError);
    expect(failure?.kind).toBe("stream");
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(2);
    expect(mocks.finishVoiceSession).toHaveBeenCalledTimes(1);
  });

  it("does not retry a failure after the socket opened", async () => {
    mocks.startVoiceSession.mockResolvedValueOnce(makeSession("first"));
    mocks.consumeTranscriptionStream.mockImplementationOnce(
      ({ onOpen }: StreamOptions) => {
        onOpen();

        return Promise.reject(new Error("dropped"));
      }
    );

    mocks.transcribeVoiceRecording.mockRejectedValue(new Error("502"));
    const run = makeRun();
    run.stopController.abort();

    const failure = await executeVoiceRun(run, makeCallbacks());

    expect(failure?.kind).toBe("stream");
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(1);
    expect(run.attempts).toBe(1);
    expect(run.retriedAfter).toBeNull();
  });

  it("returns a session failure without a retry for a client error", async () => {
    mocks.startVoiceSession.mockRejectedValueOnce(new Error("forbidden"));

    const failure = await executeVoiceRun(makeRun(), makeCallbacks());

    expect(failure?.kind).toBe("session");
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(1);
  });

  it("retries a start that failed with a lost connection exactly once", async () => {
    mocks.startVoiceSession
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(makeSession("second"));
    mocks.consumeTranscriptionStream.mockResolvedValueOnce(undefined);
    const run = makeRun();

    const failure = await executeVoiceRun(run, makeCallbacks());

    expect(failure).toBeNull();
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(2);
    expect(run.attempts).toBe(2);
    expect(run.retriedAfter).toBe("start");
  });

  it("does not retry a start the gateway refused with a 502", async () => {
    mocks.startVoiceSession.mockRejectedValueOnce(
      new ORPCError("UPSTREAM_ERROR", { status: 502 })
    );

    const failure = await executeVoiceRun(makeRun(), makeCallbacks());

    expect(failure?.kind).toBe("session");
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(1);
  });

  it("gives the session back and streams nothing when stopped while it starts", async () => {
    const sessionStart = createDeferred<VoiceSessionDto>();
    mocks.startVoiceSession.mockReturnValueOnce(sessionStart.promise);
    const run = makeRun();
    const callbacks = makeCallbacks();

    const execution = executeVoiceRun(run, callbacks);
    await vi.waitFor(() => expect(mocks.startVoiceSession).toHaveBeenCalled());
    run.isStopping = true;
    sessionStart.resolve(makeSession("late"));
    const failure = await execution;

    expect(failure).toBeNull();
    expect(mocks.finishVoiceSession).toHaveBeenCalledWith("late", 0);
    expect(mocks.consumeTranscriptionStream).not.toHaveBeenCalled();
    expect(callbacks.onSessionStarted).not.toHaveBeenCalled();
    expect(run.attempts).toBe(1);
  });

  it("treats a stop with no transcript as done, not as a failure", async () => {
    mocks.startVoiceSession.mockResolvedValueOnce(makeSession("silent"));
    const noTranscript = Object.assign(new Error("no transcript"), {
      name: "AI_NoTranscriptGeneratedError",
    });
    mocks.consumeTranscriptionStream.mockImplementationOnce(
      ({ onOpen }: StreamOptions) => {
        onOpen();
        run.isStopping = true;

        return Promise.reject(noTranscript);
      }
    );
    const run = makeRun();

    const failure = await executeVoiceRun(run, makeCallbacks());

    expect(failure).toBeNull();
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(1);
  });

  it("still fails on a no-transcript error when nobody stopped the run", async () => {
    mocks.startVoiceSession.mockResolvedValueOnce(makeSession("odd"));
    mocks.consumeTranscriptionStream.mockImplementationOnce(
      ({ onOpen }: StreamOptions) => {
        onOpen();

        return Promise.reject(
          Object.assign(new Error("x"), {
            name: "AI_NoTranscriptGeneratedError",
          })
        );
      }
    );

    mocks.transcribeVoiceRecording.mockRejectedValue(new Error("502"));
    const run = makeRun();
    run.stopController.abort();

    const failure = await executeVoiceRun(run, makeCallbacks());

    expect(failure?.kind).toBe("stream");
  });

  it("ends without a retry when cancelled while the connection is opening", async () => {
    mocks.startVoiceSession.mockResolvedValue(makeSession("first"));
    mocks.consumeTranscriptionStream.mockImplementationOnce(
      ({ abortSignal }: StreamOptions) =>
        new Promise<void>((_resolve, reject) => {
          abortSignal.addEventListener("abort", () =>
            reject(new Error("aborted"))
          );
        })
    );
    const run = makeRun();

    const execution = executeVoiceRun(run, makeCallbacks());
    await vi.waitFor(() =>
      expect(mocks.consumeTranscriptionStream).toHaveBeenCalled()
    );
    run.isStopping = true;
    run.isCancelled = true;
    run.abortController.abort();
    const failure = await execution;

    expect(failure).toBeNull();
    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(1);
  });

  it("starts no session when stopped while the microphone is opening", async () => {
    const captureStart = createDeferred<AudioCapture>();
    mocks.startAudioCapture.mockReturnValueOnce(captureStart.promise);
    const run = makeRun();

    const execution = executeVoiceRun(run, makeCallbacks());
    run.isStopping = true;
    captureStart.resolve(makeCapture());
    const failure = await execution;

    expect(failure).toBeNull();
    expect(mocks.startVoiceSession).not.toHaveBeenCalled();
  });

  it("fails when the final text times out and the fallback fails too", async () => {
    vi.useFakeTimers();
    mocks.startVoiceSession.mockResolvedValueOnce(makeSession("first"));
    mocks.transcribeVoiceRecording.mockRejectedValue(new Error("502"));
    openThenWaitForAbort();
    const run = makeRun();

    const execution = executeVoiceRun(run, makeCallbacks());
    await vi.waitFor(() =>
      expect(mocks.consumeTranscriptionStream).toHaveBeenCalled()
    );
    run.isStopping = true;
    beginVoiceRunFinalization(run);
    await vi.advanceTimersByTimeAsync(2000);
    const failure = await execution;

    expect(failure?.kind).toBe("stream");
    expect((failure?.cause as Error).message).toBe("502");
  });

  it("transcribes the whole recording when the final text times out", async () => {
    vi.useFakeTimers();
    const capture = makeCapture();
    mocks.startAudioCapture.mockResolvedValueOnce(capture);
    mocks.startVoiceSession.mockResolvedValueOnce(makeSession("first"));
    openThenWaitForAbort();
    const run = makeRun();

    const execution = executeVoiceRun(run, makeCallbacks());
    await vi.waitFor(() =>
      expect(mocks.consumeTranscriptionStream).toHaveBeenCalled()
    );
    run.isStopping = true;
    beginVoiceRunFinalization(run);
    expect(capture.finishStream).toHaveBeenCalledTimes(1);
    expect(run.abortController.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    const failure = await execution;

    expect(run.abortController.signal.aborted).toBe(true);
    expect(failure).toBeNull();
    expect(run.fallback).toEqual({
      cause: "finalize_timeout",
      outcome: "completed",
    });
  });
});

describe("executeVoiceRun without a live stream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.finishVoiceSession.mockResolvedValue({});
    mocks.transcribeVoiceRecording.mockResolvedValue({ text: "весь текст" });
    mocks.startAudioCapture.mockImplementation(() =>
      Promise.resolve(makeCapture())
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const failTwice = () => {
    mocks.startVoiceSession
      .mockResolvedValueOnce(makeSession("first"))
      .mockResolvedValueOnce(makeSession("second"));
    failBeforeOpen();
    failBeforeOpen();
  };

  /** Starts a run and waits until it has gone on recording without a stream. */
  const startOffline = async () => {
    const run = makeRun();
    const callbacks = makeCallbacks();
    const execution = executeVoiceRun(run, callbacks);
    await vi.waitUntil(
      () => vi.mocked(callbacks.onOffline).mock.calls.length > 0
    );

    return { run, callbacks, execution };
  };

  it("keeps recording until the stop, then replaces the text", async () => {
    failTwice();
    const { run, callbacks, execution } = await startOffline();
    expect(mocks.transcribeVoiceRecording).not.toHaveBeenCalled();
    expect(mocks.finishVoiceSession).toHaveBeenCalledTimes(1);

    beginVoiceRunFinalization(run);
    const failure = await execution;

    expect(failure).toBeNull();
    expect(mocks.transcribeVoiceRecording).toHaveBeenCalledWith(
      "second",
      expect.any(Uint8Array),
      expect.any(AbortSignal)
    );
    expect(mocks.transcribeVoiceRecording.mock.calls[0][1]).toHaveLength(
      HALF_SECOND_BYTES / 2
    );
    expect(callbacks.onTranscriptEvent).toHaveBeenCalledWith({
      type: "replace",
      text: "весь текст",
    });
    expect(run.fallback).toEqual({ cause: "connect", outcome: "completed" });
    expect(run.finalizeTimeoutId).toBeNull();
    expect(mocks.finishVoiceSession).not.toHaveBeenCalledWith(
      "second",
      expect.anything()
    );
  });

  it("uses the same session after a stream that broke midway", async () => {
    mocks.startVoiceSession.mockResolvedValueOnce(makeSession("first"));
    mocks.consumeTranscriptionStream.mockImplementationOnce(
      ({ onOpen }: StreamOptions) => {
        onOpen();

        return Promise.reject(new Error("dropped"));
      }
    );
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    await execution;

    expect(mocks.startVoiceSession).toHaveBeenCalledTimes(1);
    expect(mocks.transcribeVoiceRecording.mock.calls[0][0]).toBe("first");
  });

  it("starts a session for the fallback when both starts were lost", async () => {
    mocks.startVoiceSession
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(makeSession("third"));
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    const failure = await execution;

    expect(failure).toBeNull();
    expect(run.fallback).toEqual({ cause: "start", outcome: "completed" });
    expect(run.sessionId).toBe("third");
    expect(mocks.transcribeVoiceRecording.mock.calls[0][0]).toBe("third");
  });

  it("falls back at once when stopped while the retry's start hangs", async () => {
    const secondStart = createDeferred<VoiceSessionDto>();
    mocks.startVoiceSession
      .mockResolvedValueOnce(makeSession("first"))
      .mockReturnValueOnce(secondStart.promise);
    failBeforeOpen();
    const run = makeRun();
    const execution = executeVoiceRun(run, makeCallbacks());
    await vi.waitFor(() =>
      expect(mocks.startVoiceSession).toHaveBeenCalledTimes(2)
    );

    run.isStopping = true;
    beginVoiceRunFinalization(run);
    await execution;

    expect(run.fallback?.outcome).toBe("completed");
    expect(mocks.transcribeVoiceRecording.mock.calls[0][0]).toBe("first");
    secondStart.resolve(makeSession("late"));
    await vi.waitFor(() =>
      expect(mocks.finishVoiceSession).toHaveBeenCalledWith("late", 0)
    );
    expect(mocks.finishVoiceSession).not.toHaveBeenCalledWith("first", 0);
  });

  it.each([
    ["a refusal", new ORPCError("TOO_MANY_REQUESTS", { status: 429 })],
    ["a lost connection", new TypeError("Failed to fetch")],
  ])(
    "records on with the first session when the retry's start ends in %s",
    async (_case, startError) => {
      mocks.startVoiceSession
        .mockResolvedValueOnce(makeSession("first"))
        .mockRejectedValueOnce(startError);
      failBeforeOpen();
      const { run, execution } = await startOffline();

      beginVoiceRunFinalization(run);
      const failure = await execution;

      expect(failure).toBeNull();
      expect(run.fallback).toEqual({ cause: "connect", outcome: "completed" });
      expect(mocks.startVoiceSession).toHaveBeenCalledTimes(2);
      expect(mocks.transcribeVoiceRecording.mock.calls[0][0]).toBe("first");
      expect(mocks.finishVoiceSession).not.toHaveBeenCalled();
    }
  );

  it("works where `AbortSignal.any` does not exist", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, "any");
    Object.defineProperty(AbortSignal, "any", {
      value: undefined,
      configurable: true,
    });
    failTwice();
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    await execution;

    Object.defineProperty(AbortSignal, "any", descriptor as PropertyDescriptor);
    expect(run.fallback?.outcome).toBe("completed");
  });

  it("gives the upload time for its size on top of the minute", async () => {
    vi.useFakeTimers();
    // 100 s of audio: 2 400 000 bytes to send, 80 s at the slowest rate.
    mocks.startAudioCapture.mockResolvedValue(
      makeCapture(100 * FALLBACK_SAMPLE_RATE_HZ * 2)
    );
    failTwice();
    mocks.transcribeVoiceRecording.mockReturnValue(
      Promise.withResolvers<never>().promise
    );
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    await vi.advanceTimersByTimeAsync(FALLBACK_TIMEOUT_MS + 79_000);
    expect(run.fallback?.outcome).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    await execution;

    expect(run.fallback?.outcome).toBe("failed");
  });

  it("asks once more after a lost answer", async () => {
    vi.useFakeTimers();
    failTwice();
    mocks.transcribeVoiceRecording
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ text: "весь текст" });
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    await vi.advanceTimersByTimeAsync(FALLBACK_RETRY_DELAY_MS);
    await execution;

    expect(mocks.transcribeVoiceRecording).toHaveBeenCalledTimes(2);
    expect(run.fallback?.outcome).toBe("completed");
  });

  it("returns the stream's failure when the fallback fails too", async () => {
    failTwice();
    mocks.transcribeVoiceRecording.mockRejectedValue(new Error("502"));
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    const failure = await execution;

    expect(failure?.kind).toBe("stream");
    expect(run.fallback?.outcome).toBe("failed");
  });

  it("gives up after its deadline", async () => {
    vi.useFakeTimers();
    failTwice();
    mocks.transcribeVoiceRecording.mockReturnValue(
      Promise.withResolvers<never>().promise
    );
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    // Half a second of audio adds well under a second.
    await vi.advanceTimersByTimeAsync(FALLBACK_TIMEOUT_MS + 1000);
    await execution;

    expect(run.fallback?.outcome).toBe("failed");
  });

  it("answers no failure when the recording holds no words", async () => {
    failTwice();
    mocks.transcribeVoiceRecording.mockResolvedValue({ text: "" });
    const { run, callbacks, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    const failure = await execution;

    expect(failure).toBeNull();
    expect(run.fallback?.outcome).toBe("nothing_heard");
    expect(callbacks.onTranscriptEvent).not.toHaveBeenCalled();
  });

  it("sends nothing when the recording is too short", async () => {
    mocks.startAudioCapture.mockResolvedValue(makeCapture(100));
    failTwice();
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    await execution;

    expect(run.fallback?.outcome).toBe("nothing_heard");
    expect(mocks.transcribeVoiceRecording).not.toHaveBeenCalled();
  });

  it("cuts a recording to what the session may send", async () => {
    const overLimit = 130 * FALLBACK_SAMPLE_RATE_HZ * 2;
    mocks.startAudioCapture.mockResolvedValue(makeCapture(overLimit));
    failTwice();
    const { run, execution } = await startOffline();

    beginVoiceRunFinalization(run);
    await execution;

    expect(run.isRecordingTruncated).toBe(true);
    expect(mocks.transcribeVoiceRecording.mock.calls[0][1]).toHaveLength(
      124 * FALLBACK_SAMPLE_RATE_HZ
    );
  });

  it("can be cancelled while it records and while it transcribes", async () => {
    failTwice();
    const recording = await startOffline();
    cancelVoiceRun(recording.run);
    await recording.execution;
    expect(mocks.transcribeVoiceRecording).not.toHaveBeenCalled();

    failTwice();
    mocks.transcribeVoiceRecording.mockReturnValue(
      Promise.withResolvers<never>().promise
    );
    const transcribing = await startOffline();
    beginVoiceRunFinalization(transcribing.run);
    await vi.waitFor(() =>
      expect(mocks.transcribeVoiceRecording).toHaveBeenCalled()
    );
    cancelVoiceRun(transcribing.run);
    const failure = await transcribing.execution;

    expect(recording.run.fallback?.outcome).toBe("cancelled");
    expect(transcribing.run.fallback?.outcome).toBe("cancelled");
    expect(failure).toBeNull();
  });
});
