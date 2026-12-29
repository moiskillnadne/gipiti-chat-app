import {
  checkSignInCodeGuessRateLimit,
  checkSignInCodeMailboxGuessRateLimit,
  type RateLimitResult,
} from "@/server/http/rate-limit";
import { MAX_CODE_CHECKS } from "@/server/modules/auth/external/attempt-policy";
import {
  type FinishWithCodeResult,
  finishWithCode,
} from "@/server/modules/auth/external/finish-with-code";
import {
  markCodeVerified,
  takeCodeCheck,
} from "@/server/modules/auth/external/queries/sign-in-codes";
import type { RegistrationContext } from "@/server/modules/auth/external/registration-context";
import { serviceAccountOf } from "@/server/modules/auth/external/sign-in-code";
import type { StepAttempt } from "@/server/modules/auth/external/sign-in-step";
import { verifyToken } from "@/server/modules/auth/reset-token";

export type SubmitSignInCodeResult =
  | FinishWithCodeResult
  | { status: "invalid_code"; attemptsLeft: number }
  /** No live code: too old, or no letter left. Ask for a new one. */
  | { status: "expired_code" }
  | { status: "too_many_attempts" };

const toRefusal = ({
  isUnavailable,
}: RateLimitResult): SubmitSignInCodeResult =>
  isUnavailable ? { status: "unavailable" } : { status: "too_many_attempts" };

/** Checks the code of the letter and, when it is right, finishes the sign-in. */
export const submitSignInCode = async ({
  found: { attempt, browserHash },
  code,
  isWipeAcknowledged,
  context,
}: {
  found: StepAttempt;
  code: string;
  isWipeAcknowledged: boolean;
  context: RegistrationContext;
}): Promise<SubmitSignInCodeResult> => {
  const finishing = { browserHash, isWipeAcknowledged, context };
  // Proven already (a second press, or a retry after a refusal).
  if (attempt.codeVerifiedAt) {
    return await finishWithCode(finishing);
  }
  if (!attempt.email) {
    return { status: "expired_code" };
  }

  const senderLimit = await checkSignInCodeGuessRateLimit({
    ip: context.ip,
    serviceAccount: serviceAccountOf(attempt),
  });
  if (!senderLimit.success) {
    return toRefusal(senderLimit);
  }

  const check = await takeCodeCheck(attempt.id, new Date());
  if (!check) {
    return attempt.codeAttempts >= MAX_CODE_CHECKS
      ? { status: "too_many_attempts" }
      : { status: "expired_code" };
  }
  // Of the address this code went to, not of an earlier look at the attempt.
  const mailboxLimit = await checkSignInCodeMailboxGuessRateLimit(check.email);
  if (!mailboxLimit.success) {
    return toRefusal(mailboxLimit);
  }
  if (!verifyToken(code, check.codeHash)) {
    const attemptsLeft = MAX_CODE_CHECKS - check.checksUsed;

    return attemptsLeft > 0
      ? { status: "invalid_code", attemptsLeft }
      : { status: "too_many_attempts" };
  }

  return (await markCodeVerified(attempt.id, check.codeHash, new Date()))
    ? await finishWithCode(finishing)
    : { status: "expired_code" };
};
