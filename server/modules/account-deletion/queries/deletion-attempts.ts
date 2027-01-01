import { and, desc, eq, gt, isNull, lt, lte, or, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";
import {
  CODE_RESEND_COOLDOWN_MS,
  CODE_TTL_MS,
  MAX_CODES_PER_ATTEMPT,
} from "@/server/modules/auth/external/attempt-policy";

export const findDeletionAttempt = async (
  userId: string,
  accountTokenVersion: number,
  executor: DatabaseExecutor = db
): Promise<SignInAttempt | null> => {
  const [attempt] = await executor
    .select()
    .from(signInAttempt)
    .where(
      and(
        eq(signInAttempt.purpose, "delete_account"),
        eq(signInAttempt.userId, userId),
        eq(signInAttempt.accountTokenVersion, accountTokenVersion),
        gt(signInAttempt.expiresAt, new Date())
      )
    )
    .orderBy(desc(signInAttempt.createdAt))
    .limit(1);

  return attempt ?? null;
};

/**
 * The attempt the account's deletion codes live on, as `openPasswordAttempt`
 * does for a first password. Call it under a lock on the account's row.
 */
export const openDeletionAttempt = async (
  executor: DatabaseExecutor,
  {
    userId,
    accountTokenVersion,
    expiresAt,
  }: { userId: string; accountTokenVersion: number; expiresAt: Date }
): Promise<SignInAttempt> => {
  const live = await findDeletionAttempt(userId, accountTokenVersion, executor);
  if (live && live.codesSent >= MAX_CODES_PER_ATTEMPT) {
    return live;
  }
  const [attempt] = live
    ? await executor
        .update(signInAttempt)
        .set({ expiresAt })
        .where(eq(signInAttempt.id, live.id))
        .returning()
    : await executor
        .insert(signInAttempt)
        .values({
          purpose: "delete_account",
          userId,
          accountTokenVersion,
          expiresAt,
        })
        .returning();

  return attempt;
};

/**
 * Puts a new code on the attempt, if it may have one now: one a minute, five an
 * attempt. The sign-in's `reserveCode` refuses this purpose on purpose.
 */
export const reserveDeletionCode = async ({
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
      codesSent: sql`${signInAttempt.codesSent} + 1`,
    })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        eq(signInAttempt.purpose, "delete_account"),
        gt(signInAttempt.expiresAt, now),
        lt(signInAttempt.codesSent, MAX_CODES_PER_ATTEMPT),
        or(
          isNull(signInAttempt.codeExpiresAt),
          lte(signInAttempt.codeExpiresAt, lastAllowedExpiry)
        )
      )
    )
    .returning({ id: signInAttempt.id });

  return reserved.length > 0;
};

/**
 * Kills a code whose letter did not leave and takes the letter off the
 * attempt's count; the wait before the next stays. Call it once for each
 * reservation. The count is taken back even when a later request has replaced
 * the code meanwhile, whose own code stays.
 */
export const dropUnsentDeletionCode = async (
  attemptId: string,
  codeHash: string
): Promise<void> => {
  await db
    .update(signInAttempt)
    .set({
      codeHash: sql`NULLIF(${signInAttempt.codeHash}, ${codeHash})`,
      codesSent: sql`GREATEST(${signInAttempt.codesSent} - 1, 0)`,
    })
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        eq(signInAttempt.purpose, "delete_account")
      )
    );
};
