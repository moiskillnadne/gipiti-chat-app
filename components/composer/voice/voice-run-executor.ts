import {
  startVoiceSession,
  type VoiceSessionDto,
} from "@/client/shared/api/voice-session";
import { startAudioCapture } from "./voice-audio-capture";
import { VoiceDictationError } from "./voice-dictation-error";
import {
  FALLBACK_SAMPLE_RATE_HZ,
  getVoiceFallbackCause,
  runVoiceFallback,
} from "./voice-fallback";
import { reportVoiceSessionFinish, type VoiceRun } from "./voice-run";
import { consumeTranscriptionStream } from "./voice-stream";
import type { VoiceTranscriptEvent } from "./voice-transcript";

/** A session that fails to connect is retried once with a new one. */
const MAX_CONNECT_ATTEMPTS = 2;

/** What a run reports to the hook that owns its React state. */
export type VoiceRunCallbacks = {
  /** RMS of a ~100 ms audio chunk. */
  onLevel: (rms: number) => void;
  /** The microphone was lost or the system took the audio away. */
  onCaptureEnded: () => void;
  onSessionStarted: (session: VoiceSessionDto) => void;
  /** The audio stream is open: the recording has begun. */
  onStreamOpened: () => void;
  onTranscriptEvent: (event: VoiceTranscriptEvent) => void;
  /** No live stream: the text will appear after the recording stops. */
  onOffline: () => void;
};

type AttemptOutcome =
  | { type: "done" }
  | { type: "retry"; failure: VoiceDictationError }
  /** Stopped while a retry's session started: that attempt's failure stands. */
  | { type: "abandoned" };

/**
 * Only a lost connection (`fetch` rejects with a TypeError) is worth a second
 * start. Every answer of the API is final. A 502 is final too: the gateway
 * refused, and a second start would spend another of the 30 starts per
 * 10 minutes.
 */
const isRetriableStartError = (error: unknown): boolean =>
  error instanceof TypeError;

/** The SDK's "no transcript" error, by name: `ai` is never imported statically here. */
const isNoTranscriptError = (error: unknown): boolean =>
  error instanceof Error && error.name === "AI_NoTranscriptGeneratedError";

/**
 * One session: starts it, connects and streams until the audio ends. A failure
 * before the gateway answered is a retry on the first attempt and an error on
 * the last; a failure after it is always an error (the text so far is kept).
 */
const runAttempt = async (
  run: VoiceRun,
  isLastAttempt: boolean,
  callbacks: VoiceRunCallbacks
): Promise<AttemptOutcome> => {
  const { capture } = run;
  if (!capture) {
    return { type: "done" };
  }
  run.hasOpened = false;
  run.hasSocketOpened = false;

  let session: VoiceSessionDto;
  run.attempts += 1;
  try {
    session = await startVoiceSession();
  } catch (error) {
    const failure = new VoiceDictationError("session", error);
    if (!isLastAttempt && isRetriableStartError(error)) {
      run.retriedAfter = "start";
      return { type: "retry", failure };
    }
    throw failure;
  }

  run.sessionId = session.id;
  run.session = session;
  run.model = session.model;
  if (run.isStopping) {
    // A retry: the audio of the recording so far is not to be lost.
    if (run.connectedAtMs !== null && !run.isCancelled) {
      return { type: "abandoned" };
    }
    // Stopped while the session was starting: nothing was streamed.
    reportVoiceSessionFinish(run, session.id, 0, { isPageHide: false });
    return { type: "done" };
  }
  callbacks.onSessionStarted(session);
  const audio = capture.openStream(session.sampleRateHz);
  run.connectedAtMs = performance.now();
  callbacks.onStreamOpened();

  try {
    await consumeTranscriptionStream({
      session,
      audio,
      abortSignal: run.abortController.signal,
      onOpen: () => {
        run.hasOpened = true;
        capture.markStreamOpened();
      },
      onSocketOpen: () => {
        run.hasSocketOpened = true;
      },
      onTranscriptEvent: callbacks.onTranscriptEvent,
    });
  } catch (error) {
    if (run.abortController.signal.aborted) {
      return { type: "done" };
    }
    if (run.isStopping && isNoTranscriptError(error)) {
      // Stopped and the gateway heard nothing: not a failure.
      return { type: "done" };
    }
    const failure = new VoiceDictationError("stream", error);
    if (!(run.hasOpened || run.isStopping || isLastAttempt)) {
      // The socket never opened: give the session back and try a new one.
      reportVoiceSessionFinish(run, session.id, 0, { isPageHide: false });
      run.retriedAfter = "connect";
      return { type: "retry", failure };
    }
    throw failure;
  }

  return { type: "done" };
};

/**
 * Opens the microphone, then runs sessions until one streams to its end.
 * Resolves with the failure that ended them, or null. Never rejects.
 */
const runLiveSessions = async (
  run: VoiceRun,
  callbacks: VoiceRunCallbacks
): Promise<VoiceDictationError | null> => {
  try {
    run.capture = await startAudioCapture({
      audioContext: run.audioContext,
      sampleRateHz: FALLBACK_SAMPLE_RATE_HZ,
      onLevel: callbacks.onLevel,
      onEnded: callbacks.onCaptureEnded,
    }).catch((error: unknown) => {
      throw new VoiceDictationError("microphone", error);
    });

    let retriedFailure: VoiceDictationError | null = null;
    for (
      let attempt = 0;
      attempt < MAX_CONNECT_ATTEMPTS && !run.isStopping;
      attempt += 1
    ) {
      const isLastAttempt = attempt + 1 === MAX_CONNECT_ATTEMPTS;
      const outcome = await runAttempt(run, isLastAttempt, callbacks);
      if (outcome.type === "done") {
        return null;
      }
      if (outcome.type === "abandoned") {
        return retriedFailure;
      }
      retriedFailure = outcome.failure;
    }

    return null;
  } catch (error) {
    return error instanceof VoiceDictationError
      ? error
      : new VoiceDictationError("stream", error);
  }
};

/**
 * One dictation: the live stream, and when it could not be used, the whole
 * recording transcribed after the stop. Resolves with the failure that ended
 * the run, or null. Never rejects.
 */
export const executeVoiceRun = async (
  run: VoiceRun,
  callbacks: VoiceRunCallbacks
): Promise<VoiceDictationError | null> => {
  const failure = await runLiveSessions(run, callbacks);
  const cause = getVoiceFallbackCause(run, failure);
  if (!cause) {
    return failure;
  }
  run.fallback = { cause, outcome: null };
  const outcome = await runVoiceFallback(run, callbacks);
  run.fallback = { cause, outcome };

  return outcome === "failed" ? failure : null;
};
