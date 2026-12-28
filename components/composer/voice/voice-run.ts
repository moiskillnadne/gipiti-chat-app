import { getApiErrorCode } from "@/client/shared/api/errors";
import {
  finishVoiceSession,
  finishVoiceSessionOnPageHide,
  type VoiceSessionDto,
} from "@/client/shared/api/voice-session";
import { clientLog } from "@/lib/client-logger";
import type { AudioCapture } from "./voice-audio-capture";
import { logVoiceError } from "./voice-dictation-error";
import type { VoiceTranscript } from "./voice-transcript";

/** After the audio ends the final text takes ~0.2 s; wait this long at most. */
const FINALIZE_TIMEOUT_MS = 2000;

/** The recording limit while there is no session to name one. */
export const FALLBACK_MAX_RECORDING_SECONDS = 180;

/** The longest duration `finish` accepts. */
const MAX_REPORTED_DURATION_MS = 600_000;

export type VoiceStopReason = "user" | "limit" | "device" | "pagehide";

/** The step that broke; `connect` and `mid_stream` split a stream failure. */
export type VoiceFailureStage =
  | "microphone"
  | "start"
  | "connect"
  | "mid_stream";

export type VoiceFallbackOutcome =
  | "completed"
  | "nothing_heard"
  | "failed"
  | "cancelled";

/** The whole recording was sent to be transcribed, or is waiting to be. */
export type VoiceRunFallback = {
  /** What made the live stream unusable. */
  cause: VoiceFailureStage | "finalize_timeout";
  /** Null while the fallback is under way. */
  outcome: VoiceFallbackOutcome | null;
};

/** One dictation from the mic click to the inserted text, kept out of React state. */
export type VoiceRun = {
  audioContext: AudioContext;
  abortController: AbortController;
  /** Aborted when the run is asked to stop, to finish or to cancel. */
  stopController: AbortController;
  /** Aborted on cancel and unmount only: it outlives the finalize timeout. */
  cancelController: AbortController;
  /** The live stream is given up: stopping leads to the fallback. */
  isOffline: boolean;
  fallback: VoiceRunFallback | null;
  /** The recording sent to the fallback had to be cut to the session's limit. */
  isRecordingTruncated: boolean;
  /** The last session started, for the fallback to use. */
  session: VoiceSessionDto | null;
  capture: AudioCapture | null;
  /** The session of the attempt in progress (the last one, once it ends). */
  sessionId: string | null;
  /** `performance.now()` when the current attempt's audio stream was opened. */
  connectedAtMs: number | null;
  /** The gateway answered on the current attempt. */
  hasOpened: boolean;
  /** The WebSocket of the current attempt opened (the real connection). */
  hasSocketOpened: boolean;
  /** Finish or cancel was asked for; nothing new may start. */
  isStopping: boolean;
  isCancelled: boolean;
  /** The final text did not arrive in time: the text is what was heard so far. */
  didFinalizeTimeOut: boolean;
  finalizeTimeoutId: ReturnType<typeof setTimeout> | null;
  /** Sessions whose `finish` has been sent, so none is reported twice. */
  reportedSessionIds: Set<string>;
  /** Sessions started in this run (a retry makes it 2). */
  attempts: number;
  /** `performance.now()` at the mic click, for the total time of the run. */
  startedAtMs: number;
  /** What failed on a first attempt that was retried with a new session. */
  retriedAfter: "start" | "connect" | null;
  /** The model of the last session started, for the log. */
  model: string | null;
  /** Why the run was stopped; the first reason wins. */
  stopReason: VoiceStopReason | null;
  /** Whether text existed when the run was cancelled or unmounted (the transcript is reused by the next run). */
  hadTextAtStop: boolean | null;
  /** The run's summary was logged (once per run, by whichever path ends it). */
  hasLogged: boolean;
};

export const createVoiceRun = (audioContext: AudioContext): VoiceRun => ({
  audioContext,
  abortController: new AbortController(),
  stopController: new AbortController(),
  cancelController: new AbortController(),
  isOffline: false,
  fallback: null,
  isRecordingTruncated: false,
  session: null,
  capture: null,
  sessionId: null,
  connectedAtMs: null,
  hasOpened: false,
  hasSocketOpened: false,
  isStopping: false,
  isCancelled: false,
  didFinalizeTimeOut: false,
  finalizeTimeoutId: null,
  reportedSessionIds: new Set(),
  attempts: 0,
  startedAtMs: performance.now(),
  retriedAfter: null,
  model: null,
  stopReason: null,
  hadTextAtStop: null,
  hasLogged: false,
});

/** Records why a run stopped; only the first reason is kept. */
export const setVoiceRunStopReason = (
  run: VoiceRun,
  reason: VoiceStopReason
): void => {
  run.stopReason ??= reason;
};

/** Drops the run: nothing of it may reach the UI any more. */
export const cancelVoiceRun = (run: VoiceRun): void => {
  run.isStopping = true;
  run.isCancelled = true;
  run.abortController.abort();
  run.cancelController.abort();
  run.stopController.abort();
};

/** Stops the wait for the final text. */
export const clearVoiceFinalizeTimeout = (run: VoiceRun): void => {
  if (run.finalizeTimeoutId !== null) {
    clearTimeout(run.finalizeTimeoutId);
    run.finalizeTimeoutId = null;
  }
};

/** False when the inserted text may be cut off. */
export const isVoiceResultComplete = (
  run: VoiceRun,
  { hasFailed, transcript }: { hasFailed: boolean; transcript: VoiceTranscript }
): boolean => {
  if (run.fallback) {
    return run.fallback.outcome === "completed" && !run.isRecordingTruncated;
  }

  // A grey tail with no final means the text may be cut off.
  return !(hasFailed || run.didFinalizeTimeOut) && transcript.interim === "";
};

/** How long the current attempt streamed; 0 when the socket never opened. */
export const getVoiceRunDurationMs = (
  run: Pick<VoiceRun, "hasOpened" | "connectedAtMs">
): number => {
  if (!run.hasOpened || run.connectedAtMs === null) {
    return 0;
  }
  const elapsedMs = Math.round(performance.now() - run.connectedAtMs);

  return Math.min(Math.max(elapsedMs, 0), MAX_REPORTED_DURATION_MS);
};

/**
 * Tells the server how long a session ran. Best effort: a failure only costs
 * the user's allowance a few seconds, so it is logged and never shown.
 */
export const reportVoiceSessionFinish = (
  run: VoiceRun,
  sessionId: string,
  durationMs: number,
  options: { isPageHide: boolean }
): void => {
  if (run.reportedSessionIds.has(sessionId)) {
    return;
  }
  run.reportedSessionIds.add(sessionId);
  if (options.isPageHide) {
    finishVoiceSessionOnPageHide(sessionId, durationMs);
    return;
  }
  finishVoiceSession(sessionId, durationMs).catch((error: unknown) => {
    clientLog.error("Voice: reporting the session end failed", {
      code: getApiErrorCode(error),
    });
  });
};

/** Stops the timer, the microphone and the audio context of a run. */
export const releaseVoiceRun = (run: VoiceRun): void => {
  clearVoiceFinalizeTimeout(run);
  if (run.capture) {
    run.capture.release();
    return;
  }
  // The microphone was not open yet; only the audio context exists.
  if (run.audioContext.state !== "closed") {
    run.audioContext.close().catch((error: unknown) => {
      clientLog.error("Voice: closing the audio context failed", {
        name: error instanceof Error ? error.name : "unknown",
      });
    });
  }
};

/**
 * Wraps a callback so that it runs only while `run` is the current run. A
 * cancelled run unwinds in the background and must not touch the UI of the
 * next one.
 */
export const createCurrentRunGuard =
  (getCurrentRun: () => VoiceRun | null, run: VoiceRun) =>
  <Args extends unknown[]>(handler: (...args: Args) => void) =>
  (...args: Args): void => {
    if (getCurrentRun() === run) {
      handler(...args);
    }
  };

/**
 * Ends the audio: the gateway then sends the final text. If it does not within
 * `FINALIZE_TIMEOUT_MS`, the session is aborted and the whole recording is
 * transcribed instead. Without a live stream the fallback does it all.
 */
export const beginVoiceRunFinalization = (run: VoiceRun): void => {
  run.stopController.abort();
  if (run.isOffline) {
    return;
  }
  run.finalizeTimeoutId = setTimeout(() => {
    run.didFinalizeTimeOut = true;
    run.abortController.abort();
  }, FINALIZE_TIMEOUT_MS);
  run.capture?.finishStream().catch((error: unknown) => {
    logVoiceError("Voice: flushing the audio failed", error);
  });
};

/** Reports the run's current session as finished, with the time it streamed. */
export const reportVoiceRunFinish = (
  run: VoiceRun,
  options: { isPageHide: boolean }
): void => {
  if (run.sessionId) {
    reportVoiceSessionFinish(
      run,
      run.sessionId,
      getVoiceRunDurationMs(run),
      options
    );
  }
};
