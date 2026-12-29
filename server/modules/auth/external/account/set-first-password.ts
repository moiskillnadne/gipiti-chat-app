import { and, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { authSession, type SignInAttempt, user } from "@/server/db/schema";
import { generateHashedPassword } from "@/server/db/utils";
import {
  checkSignInCodeGuessRateLimit,
  checkSignInCodeMailboxGuessRateLimit,
  type RateLimitResult,
} from "@/server/http/rate-limit";
import { type Account, toAccount } from "@/server/modules/auth/account";
import { MAX_CODE_CHECKS } from "@/server/modules/auth/external/attempt-policy";
import {
  findPasswordAttempt,
  spendPasswordCode,
} from "@/server/modules/auth/external/queries/password-attempts";
import { takeCodeCheck } from "@/server/modules/auth/external/queries/sign-in-codes";
import { grantEmailBonusSafely } from "@/server/modules/auth/external/register-with-service";
import { isAcceptablePassword } from "@/server/modules/auth/password-policy";
import { verifyToken } from "@/server/modules/auth/reset-token";
import { rememberTokenVersion } from "@/server/modules/auth/token-version";
import { grantDeferredWelcomeBonus } from "@/server/modules/billing/balance";
import { getUserById } from "@/server/modules/users/queries/get-by-id";
import { PASSWORD_CHANGED_REVOCATION_REASON } from "@/server/modules/users/queries/update-user-password";

export type SetFirstPasswordResult =
  /** `account` carries the token version the account has after the change. */
  | { status: "password_set"; account: Account }
  | { status: "password_already_set" }
  | { status: "weak_password" }
  | { status: "invalid_code"; attemptsLeft: number }
  | { status: "expired_code" }
  | { status: "too_many_attempts" }
  | { status: "limiter_unavailable" }
  | { status: "no_account" };

type StoreResult =
  | { status: "stored"; account: Account; wasVerified: boolean }
  | { status: "password_already_set" }
  | { status: "expired_code" };

/**
 * Writes the password under a lock on the account's row: only while there is
 * none, and only while the token version is the one the code was asked under.
 * Sessions end as with any new password; linked services and API keys stay.
 */
const storePassword = (
  attempt: SignInAttempt,
  userId: string,
  codeHash: string,
  hashedPassword: string
): Promise<StoreResult> =>
  db.transaction(async (tx): Promise<StoreResult> => {
    const [account] = await tx
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");
    if (account?.password) {
      return { status: "password_already_set" };
    }
    const isCurrent =
      account !== undefined &&
      account.tokenVersion === attempt.accountTokenVersion &&
      (await spendPasswordCode(tx, attempt.id, codeHash));
    if (!isCurrent) {
      return { status: "expired_code" };
    }

    const now = new Date();
    const [updated] = await tx
      .update(user)
      .set({
        password: hashedPassword,
        // The code proves the mailbox.
        emailVerified: true,
        emailVerificationCode: null,
        emailVerificationCodeExpiry: null,
        emailVerificationAttempts: 0,
        resetPasswordToken: null,
        resetPasswordTokenExpiry: null,
        tokenVersion: sql`${user.tokenVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(user.id, userId))
      .returning();
    await tx
      .update(authSession)
      .set({
        revokedAt: now,
        revokedReason: PASSWORD_CHANGED_REVOCATION_REASON,
      })
      .where(
        and(eq(authSession.userId, userId), isNull(authSession.revokedAt))
      );
    if (account.signupPlatform !== null && !account.emailVerified) {
      await grantDeferredWelcomeBonus(userId, tx);
    }

    return {
      status: "stored",
      account: toAccount(updated),
      wasVerified: account.emailVerified,
    };
  });

const toRefusal = ({
  isUnavailable,
}: RateLimitResult): SetFirstPasswordResult =>
  isUnavailable
    ? { status: "limiter_unavailable" }
    : { status: "too_many_attempts" };

/** Sets the password of an account that has none, on a code from a letter. */
export const setFirstPassword = async ({
  userId,
  code,
  newPassword,
  ip,
}: {
  userId: string;
  code: string;
  newPassword: string;
  ip: string | null;
}): Promise<SetFirstPasswordResult> => {
  // Checked first: it spends no check of the code.
  if (!isAcceptablePassword(newPassword)) {
    return { status: "weak_password" };
  }
  const found = await getUserById(userId);
  if (!found) {
    return { status: "no_account" };
  }
  if (found.password !== null) {
    return { status: "password_already_set" };
  }
  const attempt = await findPasswordAttempt(userId, found.tokenVersion);
  if (!attempt) {
    return { status: "expired_code" };
  }

  const senderLimit = await checkSignInCodeGuessRateLimit({
    ip,
    serviceAccount: null,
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
  const mailboxLimit = await checkSignInCodeMailboxGuessRateLimit(
    check.email,
    "first-password"
  );
  if (!mailboxLimit.success) {
    return toRefusal(mailboxLimit);
  }
  if (!verifyToken(code, check.codeHash)) {
    const attemptsLeft = MAX_CODE_CHECKS - check.checksUsed;

    return attemptsLeft > 0
      ? { status: "invalid_code", attemptsLeft }
      : { status: "too_many_attempts" };
  }

  const stored = await storePassword(
    attempt,
    userId,
    check.codeHash,
    generateHashedPassword(newPassword)
  );
  if (stored.status !== "stored") {
    return stored;
  }

  await rememberTokenVersion(userId, stored.account.tokenVersion);
  if (!stored.wasVerified) {
    await grantEmailBonusSafely(userId);
  }
  // Loaded on first use, as in `sign-in-code.ts`.
  const { sendPasswordChangedEmail } = await import(
    "@/server/modules/email/send-password-changed"
  );
  await sendPasswordChangedEmail({ email: stored.account.email });

  return { status: "password_set", account: stored.account };
};
