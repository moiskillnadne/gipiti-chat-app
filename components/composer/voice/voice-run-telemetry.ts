import { isUnverifiedEmailError } from "@/client/shared/api/voice-error-message";
import { clientLog } from "@/lib/client-logger";
import {
  describeErrorForLog,
  type VoiceDictationError,
} from "./voice-dictation-error";
import {
  getVoiceRunDurationMs,
  type VoiceFailureStage,
  type VoiceFallbackOutcome,
  type VoiceRun,
  type VoiceRunFallback,
  type VoiceStopReason,
} from "./voice-run";

export type VoiceRunOutcome =
  | "completed"
  | "cancelled"
  | "nothing_heard"
  | "failed"
  /** The server said no until the email is verified: expected, not an error. */
  | "refused";

/** The fields of a run the summary reads (a run that never began has defaults). */
export type VoiceRunLogSnapshot = Pick<
  VoiceRun,
  | "hasOpened"
  | "hasSocketOpened"
  | "sessionId"
  | "stopReason"
  | "connectedAtMs"
  | "attempts"
  | "startedAtMs"
  | "retriedAfter"
  | "didFinalizeTimeOut"
  | "model"
  | "fallback"
  | "session"
>;

/** Safe fields only: no transcript, no length of it, no token, no URL. */
export type VoiceRunLog = {
  outcome: VoiceRunOutcome;
  refusalReason?: "email_not_verified";
  failureKind?: VoiceDictationError["kind"];
  failureStage?: VoiceFailureStage;
  errorName?: string;
  errorCode?: string;
  statusCode?: number;
  attempts: number;
  /** The WebSocket of the last attempt opened: false with a started session means it never connected. */
  hasSocketOpened: boolean;
  sessionId: string | null;
  stopReason: VoiceStopReason | null;
  retriedAfter?: "start" | "connect";
  streamedMs: number;
  totalMs: number;
  didFinalizeTimeOut: boolean;
  hadText: boolean;
  model: string | null;
  /** The whole recording was sent to be transcribed instead. */
  usedFallback: boolean;
  fallbackCause?: VoiceRunFallback["cause"];
  fallbackOutcome?: VoiceFallbackOutcome;
};

type DescribeOptions = {
  failure: VoiceDictationError | null;
  outcome: VoiceRunOutcome;
  /** Whether any words were recognised; never the words themselves. */
  hadText: boolean;
};

const describeFailureError = (
  failure: VoiceDictationError
): Pick<VoiceRunLog, "errorName" | "errorCode" | "statusCode"> => {
  const { name, code, statusCode } = describeErrorForLog(failure.cause);

  return { errorName: name, errorCode: code, statusCode };
};

export const getVoiceFailureStage = (
  run: VoiceRunLogSnapshot,
  failure: VoiceDictationError
): VoiceFailureStage => {
  if (failure.kind === "microphone") {
    return "microphone";
  }
  if (failure.kind === "session") {
    return "start";
  }

  // Through our relay the socket opens before the gateway has answered, so
  // only its first answer shows that the connection was made.
  const isConnected = run.session?.gatewayBaseUrl
    ? run.hasOpened
    : run.hasSocketOpened;

  return isConnected ? "mid_stream" : "connect";
};

/** A run that failed before it began: only the microphone step, no sessions. */
export const createEmptyRunSnapshot = (): VoiceRunLogSnapshot => ({
  hasOpened: false,
  hasSocketOpened: false,
  sessionId: null,
  stopReason: null,
  connectedAtMs: null,
  attempts: 0,
  startedAtMs: performance.now(),
  retriedAfter: null,
  didFinalizeTimeOut: false,
  model: null,
  fallback: null,
  session: null,
});

/** A failure wins over a cancel; a stop with no words and no failure is "nothing heard". */
export const decideVoiceRunOutcome = ({
  failure,
  isCancelled,
  hadText,
}: {
  failure: VoiceDictationError | null;
  isCancelled: boolean;
  hadText: boolean;
}): VoiceRunOutcome => {
  if (failure) {
    const isRefusal =
      failure.kind === "session" && isUnverifiedEmailError(failure.cause);

    return isRefusal ? "refused" : "failed";
  }
  if (isCancelled) {
    return "cancelled";
  }

  return hadText ? "completed" : "nothing_heard";
};

export const describeVoiceRunForLog = (
  run: VoiceRunLogSnapshot,
  { failure, outcome, hadText }: DescribeOptions
): VoiceRunLog => ({
  outcome,
  ...(outcome === "refused"
    ? { refusalReason: "email_not_verified" as const }
    : {}),
  ...(failure
    ? {
        failureKind: failure.kind,
        failureStage: getVoiceFailureStage(run, failure),
        ...describeFailureError(failure),
      }
    : {}),
  attempts: run.attempts,
  hasSocketOpened: run.hasSocketOpened,
  sessionId: run.sessionId,
  stopReason: run.stopReason,
  retriedAfter: run.retriedAfter ?? undefined,
  streamedMs: getVoiceRunDurationMs(run),
  totalMs: Math.max(Math.round(performance.now() - run.startedAtMs), 0),
  didFinalizeTimeOut: run.didFinalizeTimeOut,
  hadText,
  model: run.model,
  usedFallback: run.fallback !== null,
  ...(run.fallback
    ? {
        fallbackCause: run.fallback.cause,
        fallbackOutcome: run.fallback.outcome ?? undefined,
      }
    : {}),
});

/** Sends the one summary event of a dictation. */
export const logVoiceRun = (
  run: VoiceRunLogSnapshot,
  options: DescribeOptions
): void => {
  const summary = describeVoiceRunForLog(run, options);
  if (options.outcome === "refused") {
    clientLog.info("Voice dictation refused", summary);
    return;
  }
  if (options.failure) {
    clientLog.error("Voice dictation failed", summary);
    return;
  }
  clientLog.info("Voice dictation ended", summary);
};

/**
 * Logs the run's one summary event; later calls for the same run do nothing.
 * `text` is only checked for being there.
 */
export const logVoiceRunOnce = (
  run: VoiceRun,
  {
    failure,
    text,
    isCancelRequested,
  }: {
    failure: VoiceDictationError | null;
    text: string;
    isCancelRequested: boolean;
  }
): void => {
  if (run.hasLogged) {
    return;
  }
  run.hasLogged = true;
  // A cancelled run's `text` may belong to the next run: use the snapshot.
  const hadText = run.hadTextAtStop ?? text.length > 0;
  const outcome = decideVoiceRunOutcome({
    failure,
    isCancelled: run.isCancelled || isCancelRequested,
    hadText,
  });
  logVoiceRun(run, { failure, outcome, hadText });
};
