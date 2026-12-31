import { and, eq, inArray, or, type SQL } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { authSession, signInAttempt, userIdentity } from "@/server/db/schema";

/** The account's attempts, and those that mailed a code to its address. */
const isAttemptOf = (userId: string, email: string): SQL | undefined =>
  or(eq(signInAttempt.userId, userId), eq(signInAttempt.email, email));

/**
 * Locks the sign-ins in flight. Call it BEFORE the lock on the account's row:
 * a sign-in locks its attempt and then the account.
 */
export const lockSignInsOfAccount = async (
  { userId, email }: { userId: string; email: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .select({ id: signInAttempt.id })
    .from(signInAttempt)
    .where(
      and(
        inArray(signInAttempt.purpose, ["sign_in", "link"]),
        isAttemptOf(userId, email)
      )
    )
    .for("update");
};

/** API sessions (their refresh tokens cascade), identities and attempts. */
export const deleteSignInData = async (
  { userId, email }: { userId: string; email: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.delete(authSession).where(eq(authSession.userId, userId));
  await executor.delete(userIdentity).where(eq(userIdentity.userId, userId));
  await executor.delete(signInAttempt).where(isAttemptOf(userId, email));
};
