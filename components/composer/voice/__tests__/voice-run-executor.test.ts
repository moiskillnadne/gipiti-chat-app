import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VoiceSessionDto } from "@/client/shared/api/voice-session";
import type { AudioCapture } from "@/components/composer/voice/voice-audio-capture";
import { VoiceDictationError } from "@/components/composer/voice/voice-dictation-error";
import {
  beginVoiceRunFinalization,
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
  startAudioCapture: vi.fn(),
  consumeTranscriptionStream: vi.fn(),
}));

vi.mock("@/client/shared/api/voice-session", () => ({
  startVoiceSession: mocks.startVoiceSession,
  finishVoiceSession: mocks.finishVoiceSession,
  finishVoiceSessionOnPageHide: mocks.finishVoiceSessionOnPageHide,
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
    sampleRateHz: 16_000,
    maxDurationSeconds: 120,
  }) as VoiceSessionDto;

const makeCapture = (): AudioCapture => ({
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
    const run = makeRun();

    const failure = await executeVoiceRun(run, makeCallbacks());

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

    const run = makeRun();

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

    const failure = await executeVoiceRun(makeRun(), makeCallbacks());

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

  it("aborts a session that does not finish within the finalize timeout", async () => {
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
  });
});
