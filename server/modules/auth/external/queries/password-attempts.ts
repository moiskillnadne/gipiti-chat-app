import { and, desc, eq, gt } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";

const isLiveOf = (userId: string, accountTokenVersion: number, now: Date) =>
  and(
    eq(signInAttempt.purpose, "set_password"),
    eq(signInAttempt.userId, userId),
    eq(signInAttempt.accountTokenVersion, accountTokenVersion),
    gt(signInAttempt.expiresAt, now)
  );

export const findPasswordAttempt = async (
  userId: string,
  accountTokenVersion: number,
  executor: DatabaseExecutor = db
): Promise<SignInAttempt | null> => {
  const [attempt] = await executor
    .select()
    .from(signInAttempt)
    .where(isLiveOf(userId, accountTokenVersion, new Date()))
    .orderBy(desc(signInAttempt.createdAt))
    .limit(1);

  return attempt ?? null;
};

/**
 * The attempt the account's codes for a first password live on: the live one,
 * kept alive, or a new one. Call it under a lock on the account's row.
 */
export const openPasswordAttempt = async (
  executor: DatabaseExecutor,
  {
    userId,
    accountTokenVersion,
    expiresAt,
  }: { userId: string; accountTokenVersion: number; expiresAt: Date }
): Promise<SignInAttempt> => {
  const live = await findPasswordAttempt(userId, accountTokenVersion, executor);
  const [attempt] = live
    ? await executor
        .update(signInAttempt)
        .set({ expiresAt })
        .where(eq(signInAttempt.id, live.id))
        .returning()
    : await executor
        .insert(signInAttempt)
        .values({
          purpose: "set_password",
          userId,
          accountTokenVersion,
          expiresAt,
        })
        .returning();

  return attempt;
};

/** Spends a right code: false when it was spent or replaced meanwhile. */
export const spendPasswordCode = async (
  executor: DatabaseExecutor,
  attemptId: string,
  codeHash: string
): Promise<boolean> => {
  const spent = await executor
    .delete(signInAttempt)
    .where(
      and(
        eq(signInAttempt.id, attemptId),
        eq(signInAttempt.codeHash, codeHash),
        gt(signInAttempt.expiresAt, new Date())
      )
    )
    .returning({ id: signInAttempt.id });

  return spent.length > 0;
};
