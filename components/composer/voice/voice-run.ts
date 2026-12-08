import { getApiErrorCode } from "@/client/shared/api/errors";
import {
  finishVoiceSession,
  finishVoiceSessionOnPageHide,
} from "@/client/shared/api/voice-session";
import { clientLog } from "@/lib/client-logger";
import type { AudioCapture } from "./voice-audio-capture";
import { logVoiceError } from "./voice-dictation-error";

/** After the audio ends the final text takes ~0.2 s; wait this long at most. */
const FINALIZE_TIMEOUT_MS = 2000;

/** The longest duration `finish` accepts. */
const MAX_REPORTED_DURATION_MS = 600_000;

export type VoiceStopReason = "user" | "limit" | "device" | "pagehide";

/** One dictation from the mic click to the inserted text, kept out of React state. */
export type VoiceRun = {
  audioContext: AudioContext;
  abortController: AbortController;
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
  if (run.finalizeTimeoutId !== null) {
    clearTimeout(run.finalizeTimeoutId);
    run.finalizeTimeoutId = null;
  }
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
 * `FINALIZE_TIMEOUT_MS`, the session is aborted and the text so far is used.
 */
export const beginVoiceRunFinalization = (run: VoiceRun): void => {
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
