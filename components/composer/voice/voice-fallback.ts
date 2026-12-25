import {
  startVoiceSession,
  transcribeVoiceRecording,
  type VoiceSessionDto,
} from "@/client/shared/api/voice-session";
import { raceAbort, whenAborted } from "./voice-abort";
import type { VoiceRecording } from "./voice-audio-capture";
import { createVoiceDeadline, type VoiceDeadline } from "./voice-deadline";
import {
  logVoiceError,
  type VoiceDictationError,
} from "./voice-dictation-error";
import { encodePcm16ToMuLaw } from "./voice-mulaw";
import {
  clearVoiceFinalizeTimeout,
  reportVoiceSessionFinish,
  type VoiceFallbackOutcome,
  type VoiceRun,
  type VoiceRunFallback,
} from "./voice-run";
import type { VoiceRunCallbacks } from "./voice-run-executor";
import { getVoiceFailureStage } from "./voice-run-telemetry";

/**
 * The rate recorded at before a session names one. The server's
 * `VOICE_STT_MODEL.sampleRateHz`; a test keeps them equal.
 */
export const FALLBACK_SAMPLE_RATE_HZ = 24_000;

/** The recording limit while there is no session to name one. */
export const FALLBACK_MAX_RECORDING_SECONDS = 180;

/** The server's smallest recording. */
const MIN_RECORDING_SECONDS = 0.3;
/** The server takes 5 s over the reservation; stay inside it. */
const OVERRUN_SECONDS = 4;
/** The server's largest body, one byte per sample. */
const MAX_AUDIO_BYTES = 4_400_000;
/**
 * Everything after the stop, retries included; the upload of the recording is
 * given its own time on top, at `SLOWEST_UPLOAD_BYTES_PER_SECOND`.
 */
export const FALLBACK_TIMEOUT_MS = 60_000;
export const SLOWEST_UPLOAD_BYTES_PER_SECOND = 30_000;
export const FALLBACK_RETRY_DELAY_MS = 1000;

const PCM_BYTES_PER_SAMPLE = 2;

/** Why the run needs the fallback, or null when it does not. */
export const getVoiceFallbackCause = (
  run: VoiceRun,
  failure: VoiceDictationError | null
): VoiceRunFallback["cause"] | null => {
  if (run.isCancelled || !run.capture) {
    return null;
  }
  if (!failure) {
    return run.didFinalizeTimeOut ? "finalize_timeout" : null;
  }
  // API refusals are final; only a lost connection is not an answer.
  const isLostStart =
    failure.kind === "session" && failure.cause instanceof TypeError;

  return failure.kind === "stream" || isLostStart
    ? getVoiceFailureStage(run, failure)
    : null;
};

/** A second try, only after a lost connection (`fetch` throws a TypeError). */
const withOneRetry = async <Value>(
  request: () => Promise<Value>,
  signal: AbortSignal
): Promise<Value> => {
  try {
    return await raceAbort(request(), signal);
  } catch (error) {
    if (!(error instanceof TypeError) || signal.aborted) {
      throw error;
    }
  }
  await raceAbort(
    new Promise((resolve) => setTimeout(resolve, FALLBACK_RETRY_DELAY_MS)),
    signal
  );

  return await raceAbort(request(), signal);
};

/**
 * The live attempt's session, unless it was already given back; else a new one,
 * whose limit then applies to the recording.
 */
const resolveSession = async (
  run: VoiceRun,
  signal: AbortSignal
): Promise<VoiceSessionDto> => {
  if (run.session && !run.reportedSessionIds.has(run.session.id)) {
    return run.session;
  }
  const session = await withOneRetry(async () => {
    const started = await startVoiceSession();
    if (signal.aborted) {
      // It came too late for anyone to use: give its seconds back.
      reportVoiceSessionFinish(run, started.id, 0, { isPageHide: false });
    }
    return started;
  }, signal);
  run.session = session;
  run.sessionId = session.id;
  run.model = session.model;
  run.hasOpened = false;

  return session;
};

/** The recording as the server takes it, cut to what the session may send. */
const encodeRecording = (
  run: VoiceRun,
  { pcm, sampleRateHz }: VoiceRecording,
  session: VoiceSessionDto
): Uint8Array<ArrayBuffer> => {
  if (session.sampleRateHz !== sampleRateHz) {
    throw new Error("The session expects another sample rate");
  }
  const maxSamples = Math.min(
    (session.maxDurationSeconds + OVERRUN_SECONDS) * sampleRateHz,
    MAX_AUDIO_BYTES
  );
  const maxBytes = maxSamples * PCM_BYTES_PER_SAMPLE;
  run.isRecordingTruncated = pcm.byteLength > maxBytes;

  return encodePcm16ToMuLaw(pcm.subarray(0, maxBytes));
};

/** Takes the recording and lets the microphone go. */
const takeRecording = async (run: VoiceRun): Promise<VoiceRecording | null> => {
  const { capture } = run;
  if (!capture) {
    return null;
  }
  await capture.finishStream();
  const recording = capture.getRecording();
  capture.release();

  return recording;
};

const transcribeRecording = async (
  run: VoiceRun,
  callbacks: VoiceRunCallbacks,
  deadline: VoiceDeadline
): Promise<VoiceFallbackOutcome> => {
  const { signal } = deadline;
  const recording = await takeRecording(run);
  const minBytes = recording
    ? recording.sampleRateHz * MIN_RECORDING_SECONDS * PCM_BYTES_PER_SAMPLE
    : 0;
  if (!recording || recording.pcm.byteLength < minBytes) {
    return "nothing_heard";
  }
  const session = await resolveSession(run, signal);
  const audio = encodeRecording(run, recording, session);
  deadline.restart(
    FALLBACK_TIMEOUT_MS +
      (audio.byteLength / SLOWEST_UPLOAD_BYTES_PER_SECOND) * 1000
  );
  const { text } = await withOneRetry(
    () => transcribeVoiceRecording(session.id, audio, signal),
    signal
  );
  if (run.isCancelled) {
    return "cancelled";
  }
  if (!text.trim()) {
    return "nothing_heard";
  }
  callbacks.onTranscriptEvent({ type: "replace", text });

  return "completed";
};

export type VoiceFallbackResult = {
  outcome: VoiceFallbackOutcome;
  /** What made it `failed`. */
  error?: unknown;
};

/**
 * Keeps recording until the user stops (or the limit does), then has the whole
 * recording transcribed, in the place of whatever was streamed. Cancelling
 * ends it at once. Never rejects.
 */
export const runVoiceFallback = async (
  run: VoiceRun,
  callbacks: VoiceRunCallbacks
): Promise<VoiceFallbackResult> => {
  let deadline: VoiceDeadline | null = null;
  try {
    run.isOffline = true;
    clearVoiceFinalizeTimeout(run);
    callbacks.onOffline();
    await whenAborted(run.stopController.signal);
    if (run.isCancelled) {
      return { outcome: "cancelled" };
    }
    deadline = createVoiceDeadline(
      run.cancelController.signal,
      FALLBACK_TIMEOUT_MS
    );

    return {
      outcome: await transcribeRecording(run, callbacks, deadline),
    };
  } catch (error) {
    if (run.isCancelled) {
      return { outcome: "cancelled" };
    }
    logVoiceError("Voice: transcribing the recording failed", error);
    return { outcome: "failed", error };
  } finally {
    deadline?.dispose();
  }
};
