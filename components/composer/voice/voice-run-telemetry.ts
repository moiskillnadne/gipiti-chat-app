import { clientLog } from "@/lib/client-logger";
import {
  describeErrorForLog,
  type VoiceDictationError,
} from "./voice-dictation-error";
import {
  getVoiceRunDurationMs,
  type VoiceRun,
  type VoiceStopReason,
} from "./voice-run";

export type VoiceRunOutcome =
  | "completed"
  | "cancelled"
  | "nothing_heard"
  | "failed";

/** The step that broke; `connect` and `mid_stream` split a stream failure. */
export type VoiceFailureStage =
  | "microphone"
  | "start"
  | "connect"
  | "mid_stream";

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
>;

/** Safe fields only: no transcript, no length of it, no token, no URL. */
export type VoiceRunLog = {
  outcome: VoiceRunOutcome;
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

const getFailureStage = (
  run: VoiceRunLogSnapshot,
  failure: VoiceDictationError
): VoiceFailureStage => {
  if (failure.kind === "microphone") {
    return "microphone";
  }
  if (failure.kind === "session") {
    return "start";
  }

  return run.hasSocketOpened ? "mid_stream" : "connect";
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
    return "failed";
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
  ...(failure
    ? {
        failureKind: failure.kind,
        failureStage: getFailureStage(run, failure),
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
});

/** Sends the one summary event of a dictation. */
export const logVoiceRun = (
  run: VoiceRunLogSnapshot,
  options: DescribeOptions
): void => {
  const summary = describeVoiceRunForLog(run, options);
  if (options.failure) {
    clientLog.error("Voice dictation failed", summary);
    return;
  }
  clientLog.info("Voice dictation ended", summary);
};
