import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { db } from "@/server/db/connection";
import { signInAttempt, user } from "@/server/db/schema";
import {
  CODE_RESEND_COOLDOWN_MS,
  CODE_TTL_MS,
  MAX_CODE_CHECKS,
  MAX_CODES_PER_ATTEMPT,
} from "@/server/modules/auth/external/attempt-policy";

/**
 * Puts a new code on the attempt, if it may have one now. The address and the
 * code are written together, always, and any earlier proof is cleared: a code
 * mailed to one address must never confirm another.
 *
 * The token version of the account that has the address now is stored too
 * (null when none has it), so that a code does not outlive a password reset
 * or "log out everywhere". `email` is normalized. An attempt for a first
 * password keeps the version of the session that asked.
 *
 * The time of the last code is read from its expiry, and holds only a letter
 * to the same address. The attempt is kept at
 * least as long as its code, so a letter sent late keeps its promise.
 */
export const reserveCode = async ({
  attemptId,
  email,
  codeHash,
  now,
}: {
  attemptId: string;
  email: string;
  codeHash: string;
  now: Date;
}): Promise<boolean> => {
  const lastAllowedExpiry = new Date(
    now.getTime() + CODE_TTL_MS - CODE_RESEND_COOLDOWN_MS
  );
  const codeExpiresAt = new Date(now.getTime() + CODE_TTL_MS);
  const reserved = await db
    .update(signInAttempt)
    .set({
      email,
      codeHash,
      codeExpiresAt,
      expiresAt: sql`GREATEST(${signInAttempt.expiresAt}, ${sql.param(codeExpiresAt, signInAttempt.expiresAt)})`,
      codeAttempts: 0,
      codeVerifiedAt: null,
      accountTokenVersion: sql`CASE WHEN ${signInAttempt.purpose} = 'set_password' THEN ${signInAttempt.accountTokenVersion} ELSE (SELECT ${user.tokenVersion} FROM ${user} WHERE lower(${user.email}) = ${email}) END`,
      codesSent: sql`${signInAttempt.codesSent} + 1`,
    })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        // The purposes these codes are for; any other keeps its own.
        inArray(signInAttempt.purpose, ["sign_in", "set_password"]),
        isNull(signInAttempt.ticketHash),
        gt(signInAttempt.expiresAt, now),
        lt(signInAttempt.codesSent, MAX_CODES_PER_ATTEMPT),
        or(
          // The minute is between letters to one address.
          ne(signInAttempt.email, email),
          isNull(signInAttempt.codeExpiresAt),
          lte(signInAttempt.codeExpiresAt, lastAllowedExpiry)
        )
      )
    )
    .returning({ id: signInAttempt.id });

  return reserved.length > 0;
};

/** Kills a code whose letter did not leave; the wait before the next stays. */
export const dropCode = async (
  attemptId: string,
  codeHash: string
): Promise<void> => {
  await db
    .update(signInAttempt)
    .set({ codeHash: null })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        eq(signInAttempt.codeHash, codeHash),
        gt(signInAttempt.expiresAt, new Date())
      )
    );
};

export type CodeCheck = {
  codeHash: string;
  email: string;
  checksUsed: number;
};

/**
 * Spends one check of the live code before anything is compared, in one
 * UPDATE, so parallel guesses cannot use more than the cap (as
 * `takeVerificationAttempt`).
 */
export const takeCodeCheck = async (
  attemptId: string,
  now: Date
): Promise<CodeCheck | null> => {
  const [check] = await db
    .update(signInAttempt)
    .set({ codeAttempts: sql`${signInAttempt.codeAttempts} + 1` })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        isNotNull(signInAttempt.codeHash),
        isNull(signInAttempt.codeVerifiedAt),
        gt(signInAttempt.codeExpiresAt, now),
        gt(signInAttempt.expiresAt, now),
        lt(signInAttempt.codeAttempts, MAX_CODE_CHECKS)
      )
    )
    .returning({
      codeHash: signInAttempt.codeHash,
      email: signInAttempt.email,
      checksUsed: signInAttempt.codeAttempts,
    });

  return check?.codeHash && check.email
    ? {
        codeHash: check.codeHash,
        email: check.email,
        checksUsed: check.checksUsed,
      }
    : null;
};

/** Records that the code was entered. False when it was replaced meanwhile. */
export const markCodeVerified = async (
  attemptId: string,
  codeHash: string,
  now: Date
): Promise<boolean> => {
  const marked = await db
    .update(signInAttempt)
    .set({ codeVerifiedAt: now })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        eq(signInAttempt.codeHash, codeHash),
        isNull(signInAttempt.codeVerifiedAt),
        gt(signInAttempt.codeExpiresAt, now),
        gt(signInAttempt.expiresAt, now)
      )
    )
    .returning({ id: signInAttempt.id });

  return marked.length > 0;
};
