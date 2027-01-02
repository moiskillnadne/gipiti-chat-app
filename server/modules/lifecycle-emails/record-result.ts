import type { EmailSend } from "@/server/db/schema";
import type { SendLifecycleEmailResult } from "@/server/modules/email/send-lifecycle-email";
import {
  alertAccountRefused,
  alertRepeatedRefusals,
} from "@/server/modules/lifecycle-emails/alerts";
import {
  MAX_ATTEMPTS,
  PERMANENT_FAILURES_TO_STOP,
} from "@/server/modules/lifecycle-emails/config";
import { updateSend } from "@/server/modules/lifecycle-emails/queries/sends";
import type { RunState } from "@/server/modules/lifecycle-emails/run-state";

const RATE_LIMIT_ERROR = "rate_limit_exceeded";
/** Marks the error of a row refused as a letter and not given up yet. */
export const HELD_PREFIX = "held:";
const ERROR_CODE_LENGTH = 64;

type Failure = Extract<SendLifecycleEmailResult, { status: "failed" }>;

const giveUp = async (
  state: RunState,
  { id, userId, kind, attempts }: EmailSend,
  errorCode: string
): Promise<void> => {
  await updateSend(id, { status: "failed", errorCode, attempts });
  state.failedCount += 1;
  console.error("[lifecycle-emails] letter given up", {
    userId,
    kind,
    errorCode,
  });
};

/** The account works after all, so what was refused was wrong by itself. */
export const giveUpSuspects = async (state: RunState): Promise<void> => {
  for (const send of state.suspects.splice(0)) {
    await giveUp(state, send, send.errorCode ?? "refused");
  }
};

const recordSent = async (
  state: RunState,
  send: EmailSend,
  values: { resendId: string | null; sentAt: Date }
): Promise<void> => {
  await updateSend(send.id, { status: "sent", errorCode: null, ...values });
  state.sent[send.kind] = (state.sent[send.kind] ?? 0) + 1;
};

/** A clear refusal: the attempt counted before the call is taken back. */
const refund = async (send: EmailSend, errorCode: string): Promise<void> => {
  await updateSend(send.id, { attempts: send.attempts - 1, errorCode });
};

/**
 * A refusal of this very letter. A key of a wrong shape looks the same, so it
 * is held until another letter goes out; three in a row stop the run, and the
 * held ones stay to be tried again.
 */
const holdRefusedLetter = async (
  state: RunState,
  send: EmailSend,
  previousError: string | null,
  errorName: string
): Promise<void> => {
  // Held once already, and the account works: the letter is the fault.
  if (previousError?.startsWith(HELD_PREFIX) && state.hasSent) {
    await giveUp(state, send, errorName);

    return;
  }
  await refund(send, `${HELD_PREFIX}${errorName}`.slice(0, ERROR_CODE_LENGTH));
  state.suspects.push({ ...send, errorCode: errorName });
  if (state.suspects.length >= PERMANENT_FAILURES_TO_STOP) {
    state.isStopped = true;
    state.suspects.length = 0;
    alertRepeatedRefusals(errorName);
  }
};

const recordFailure = async (
  state: RunState,
  send: EmailSend,
  previousError: string | null,
  failure: Failure
): Promise<void> => {
  const { errorName } = failure;
  console.warn("[lifecycle-emails] letter not sent", {
    userId: send.userId,
    kind: send.kind,
    errorName,
  });
  if (failure.isSentBefore) {
    // The key was used with another body: the first letter did go out.
    await recordSent(state, send, { resendId: null, sentAt: send.createdAt });

    return;
  }
  if (failure.scope === "account") {
    await refund(send, errorName);
    state.isStopped = true;
    alertAccountRefused(errorName);

    return;
  }
  if (errorName === RATE_LIMIT_ERROR) {
    await refund(send, errorName);

    return;
  }
  if (!failure.isRetryable) {
    await holdRefusedLetter(state, send, previousError, errorName);

    return;
  }
  if (send.attempts >= MAX_ATTEMPTS) {
    await giveUp(state, send, errorName);

    return;
  }
  await updateSend(send.id, { errorCode: errorName });
};

/** Writes down what Resend said about the claimed letter. */
export const recordResult = async (
  state: RunState,
  send: EmailSend,
  previousError: string | null,
  result: SendLifecycleEmailResult
): Promise<void> => {
  if (result.status === "failed") {
    await recordFailure(state, send, previousError, result);

    return;
  }
  state.hasSent = true;
  await recordSent(state, send, { resendId: result.id, sentAt: new Date() });
  await giveUpSuspects(state);
};
