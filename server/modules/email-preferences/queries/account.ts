import { eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import type { LettersAccountFacts } from "@/server/modules/email-preferences/eligibility";

export type LettersAccount = LettersAccountFacts & { email: string };

const columns = {
  email: user.email,
  deletedAt: user.deletedAt,
  emailVerified: user.emailVerified,
  signupBonusWithheldReason: user.signupBonusWithheldReason,
};

export const findLettersAccount = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<LettersAccount | undefined> => {
  const [account] = await executor
    .select(columns)
    .from(user)
    .where(eq(user.id, userId));

  return account;
};

/**
 * The same with the row locked until the transaction ends, the lock the
 * deletion of an account takes. Call it first in the transaction and read
 * everything else after it.
 */
export const lockLettersAccount = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<LettersAccount | undefined> => {
  const [account] = await executor
    .select(columns)
    .from(user)
    .where(eq(user.id, userId))
    .for("no key update");

  return account;
};
