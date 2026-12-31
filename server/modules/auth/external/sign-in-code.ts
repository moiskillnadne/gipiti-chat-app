import { randomInt } from "node:crypto";

import type { SignInAttempt } from "@/server/db/schema";
import {
  checkSignInCodeMailboxSendRateLimit,
  checkSignInCodeSendRateLimit,
  type RateLimitResult,
  takeSignInCodeMailboxPause,
} from "@/server/http/rate-limit";
import {
  CODE_RESEND_COOLDOWN_MS,
  CODE_TTL_MS,
  MAX_CODES_PER_ATTEMPT,
} from "@/server/modules/auth/external/attempt-policy";
import {
  dropCode,
  reserveCode,
} from "@/server/modules/auth/external/queries/sign-in-codes";
import { hashToken } from "@/server/modules/auth/reset-token";

const CODE_DIGITS = 6;
const COOLDOWN_SECONDS = CODE_RESEND_COOLDOWN_MS / 1000;

export type SendSignInCodeResult =
  | { status: "sent"; resendInSeconds: number }
  /** A code a minute. */
  | { status: "wait"; resendInSeconds: number }
  /** The attempt's or the mailbox's letters are used up. */
  | { status: "too_many_letters" }
  | { status: "send_failed" };

export const secondsUntilNextCode = (
  { codeExpiresAt }: Pick<SignInAttempt, "codeExpiresAt">,
  now = Date.now()
): number => {
  if (!codeExpiresAt) {
    return 0;
  }
  const sentAt = codeExpiresAt.getTime() - CODE_TTL_MS;

  return Math.max(
    0,
    Math.ceil((sentAt + CODE_RESEND_COOLDOWN_MS - now) / 1000)
  );
};

/** The key of the limits that follow one service account around. */
export const serviceAccountOf = ({
  provider,
  providerUserId,
}: Pick<SignInAttempt, "provider" | "providerUserId">): string | null =>
  provider && providerUserId ? `${provider}:${providerUserId}` : null;

/**
 * Whether codes of a purpose are sent here. A new purpose has to be decided
 * before this compiles; `reserveCode` refuses any it does not name.
 */
const IS_SENT_HERE: Record<SignInAttempt["purpose"], boolean> = {
  sign_in: true,
  set_password: true,
  link: false,
  delete_account: false,
};

const toRefusal = ({ isUnavailable }: RateLimitResult): SendSignInCodeResult =>
  isUnavailable ? { status: "send_failed" } : { status: "too_many_letters" };

/** Mails a new code to `email` and makes it the attempt's only one. */
export const sendSignInCode = async ({
  attempt,
  email,
  ip,
}: {
  attempt: SignInAttempt;
  email: string;
  ip: string | null;
}): Promise<SendSignInCodeResult> => {
  if (IS_SENT_HERE[attempt.purpose] === false) {
    return { status: "send_failed" };
  }
  if (attempt.codesSent >= MAX_CODES_PER_ATTEMPT) {
    return { status: "too_many_letters" };
  }
  // The attempt's minute holds a second letter to the same address. A mistyped
  // one can be corrected at once; each mailbox still has a minute of its own.
  const isSameAddress = attempt.email === null || attempt.email === email;
  const resendInSeconds = isSameAddress ? secondsUntilNextCode(attempt) : 0;
  if (resendInSeconds > 0) {
    return { status: "wait", resendInSeconds };
  }

  const senderLimit = await checkSignInCodeSendRateLimit({
    ip,
    serviceAccount: serviceAccountOf(attempt),
  });
  if (!senderLimit.success) {
    return toRefusal(senderLimit);
  }

  const purpose =
    attempt.purpose === "set_password" ? "first-password" : "sign-in";
  // After the sender's limits, so that someone past them cannot hold a
  // mailbox's minute for ever.
  const pause = await takeSignInCodeMailboxPause(email, purpose);
  if (!pause.success) {
    return pause.isUnavailable
      ? { status: "send_failed" }
      : {
          status: "wait",
          resendInSeconds: pause.waitSeconds ?? COOLDOWN_SECONDS,
        };
  }

  const code = randomInt(0, 10 ** CODE_DIGITS)
    .toString()
    .padStart(CODE_DIGITS, "0");
  const codeHash = hashToken(code);
  const isReserved = await reserveCode({
    attemptId: attempt.id,
    email,
    codeHash,
    now: new Date(),
  });
  // Another request got there first.
  if (!isReserved) {
    return { status: "wait", resendInSeconds: COOLDOWN_SECONDS };
  }

  // Counted only now: of parallel requests one gets this far, so they cannot
  // use up the mailbox owner's hour.
  const mailboxLimit = await checkSignInCodeMailboxSendRateLimit(
    email,
    purpose
  );
  if (!mailboxLimit.success) {
    await dropCode(attempt.id, codeHash);

    return toRefusal(mailboxLimit);
  }

  // Loaded on first use: the mail client refuses to load without its key, and
  // the API's router reaches this module.
  const { sendSignInCodeEmail } = await import(
    "@/server/modules/email/send-sign-in-code"
  );
  const { success } = await sendSignInCodeEmail({
    email,
    code,
    isForFirstPassword: attempt.purpose === "set_password",
  });
  if (!success) {
    await dropCode(attempt.id, codeHash);

    return { status: "send_failed" };
  }

  return { status: "sent", resendInSeconds: COOLDOWN_SECONDS };
};
