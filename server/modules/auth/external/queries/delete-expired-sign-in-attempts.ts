import { lte } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { signInAttempt } from "@/server/db/schema";

/** Deletes attempts that have expired by `now`; returns how many were removed. */
export const deleteExpiredSignInAttempts = async (
  now: Date,
  executor: DatabaseExecutor = db
): Promise<number> => {
  const deleted = await executor
    .delete(signInAttempt)
    .where(lte(signInAttempt.expiresAt, now))
    .returning({ id: signInAttempt.id });

  return deleted.length;
};
