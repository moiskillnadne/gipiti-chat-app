import { randomInt } from "node:crypto";

import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type SignInAttempt, user } from "@/server/db/schema";
import {
  checkSignInCodeMailboxSendRateLimit,
  checkSignInCodeSendRateLimit,
  peekSignInCodeMailboxSendRateLimit,
  type RateLimitResult,
  takeSignInCodeMailboxPause,
} from "@/server/http/rate-limit";
import {
  dropUnsentDeletionCode,
  openDeletionAttempt,
  reserveDeletionCode,
} from "@/server/modules/account-deletion/queries/deletion-attempts";
import {
  ATTEMPT_TTL_MS,
  CODE_RESEND_COOLDOWN_MS,
  MAX_CODES_PER_ATTEMPT,
} from "@/server/modules/auth/external/attempt-policy";
import { secondsUntilNextCode } from "@/server/modules/auth/external/sign-in-code";
import { hashToken } from "@/server/modules/auth/reset-token";

const CODE_DIGITS = 6;
const COOLDOWN_SECONDS = CODE_RESEND_COOLDOWN_MS / 1000;
/** Only a signed-in caller spends it, like the first password's codes. */
const MAILBOX_BUCKET = "first-password";

export type RequestDeletionCodeResult =
  | { status: "sent" }
  | { status: "wait"; resendInSeconds: number }
  | { status: "too_many_letters" }
  | { status: "send_failed" }
  /** The account has a password, which is what proves the request. */
  | { status: "password_required" }
  | { status: "no_account" };

const toRefusal = ({
  isUnavailable,
}: RateLimitResult): RequestDeletionCodeResult =>
  isUnavailable ? { status: "send_failed" } : { status: "too_many_letters" };

/**
 * The mailbox's hour counts only letters that left, so it is looked at before
 * the reservation, where a refusal leaves an earlier code alive, and counted
 * after the send. Parallel requests stay bounded without counting first: the
 * look comes after the mailbox's minute is taken, so one letter at a time is on
 * its way to a mailbox, and an attempt takes one reservation a minute and five
 * delivered letters. A send slower than that minute can let one more through.
 */
const sendCode = async ({
  attempt,
  email,
  ip,
}: {
  attempt: SignInAttempt;
  email: string;
  ip: string | null;
}): Promise<RequestDeletionCodeResult> => {
  if (attempt.codesSent >= MAX_CODES_PER_ATTEMPT) {
    return { status: "too_many_letters" };
  }
  const resendInSeconds = secondsUntilNextCode(attempt);
  if (resendInSeconds > 0) {
    return { status: "wait", resendInSeconds };
  }
  const senderLimit = await checkSignInCodeSendRateLimit({
    ip,
    serviceAccount: null,
  });
  if (!senderLimit.success) {
    return toRefusal(senderLimit);
  }
  const pause = await takeSignInCodeMailboxPause(email, MAILBOX_BUCKET);
  if (!pause.success) {
    return pause.isUnavailable
      ? { status: "send_failed" }
      : {
          status: "wait",
          resendInSeconds: pause.waitSeconds ?? COOLDOWN_SECONDS,
        };
  }

  const mailboxRoom = await peekSignInCodeMailboxSendRateLimit(
    email,
    MAILBOX_BUCKET
  );
  if (!mailboxRoom.success) {
    return toRefusal(mailboxRoom);
  }

  const code = randomInt(0, 10 ** CODE_DIGITS)
    .toString()
    .padStart(CODE_DIGITS, "0");
  const codeHash = hashToken(code);
  const isReserved = await reserveDeletionCode({
    attemptId: attempt.id,
    email,
    codeHash,
    now: new Date(),
  });
  if (!isReserved) {
    return { status: "wait", resendInSeconds: COOLDOWN_SECONDS };
  }
  // Loaded on first use: the mail client refuses to load without its key.
  const { sendAccountDeletionCodeEmail } = await import(
    "@/server/modules/email/send-account-deletion"
  );
  const { success } = await sendAccountDeletionCodeEmail({ email, code });
  if (!success) {
    await dropUnsentDeletionCode(attempt.id, codeHash);
    return { status: "send_failed" };
  }
  // The letter has left, so the answer here refuses nothing.
  await checkSignInCodeMailboxSendRateLimit(email, MAILBOX_BUCKET);

  return { status: "sent" };
};

/** Mails a code to an account without a password, to prove it wants to go. */
export const requestDeletionCode = async ({
  userId,
  ip,
}: {
  userId: string;
  ip: string | null;
}): Promise<RequestDeletionCodeResult> => {
  const opened = await db.transaction(async (tx) => {
    const [account] = await tx
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");
    if (!account || account.deletedAt) {
      return { status: "no_account" } as const;
    }
    if (account.password !== null) {
      return { status: "password_required" } as const;
    }
    const attempt = await openDeletionAttempt(tx, {
      userId,
      accountTokenVersion: account.tokenVersion,
      expiresAt: new Date(Date.now() + ATTEMPT_TTL_MS),
    });

    return { status: "opened", attempt, email: account.email } as const;
  });

  return opened.status === "opened"
    ? await sendCode({ attempt: opened.attempt, email: opened.email, ip })
    : opened;
};
