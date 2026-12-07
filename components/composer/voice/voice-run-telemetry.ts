import { clientLog } from "@/lib/client-logger";
import {
  describeErrorForLog,
  type VoiceDictationError,
} from "./voice-dictation-error";
import { getVoiceRunDurationMs, type VoiceRun } from "./voice-run";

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

  return run.hasOpened ? "mid_stream" : "connect";
};

/** A run that failed before it began: only the microphone step, no sessions. */
export const createEmptyRunSnapshot = (): VoiceRunLogSnapshot => ({
  hasOpened: false,
  connectedAtMs: null,
  attempts: 0,
  startedAtMs: performance.now(),
  retriedAfter: null,
  didFinalizeTimeOut: false,
  model: null,
});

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
