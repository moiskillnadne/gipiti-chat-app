import { desc, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type EmailConsent, emailConsent } from "@/server/db/schema";

/** The consent or withdrawal in force: the account's row with the highest id. */
export const findLatestConsent = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<EmailConsent | undefined> => {
  const [consent] = await executor
    .select()
    .from(emailConsent)
    .where(eq(emailConsent.userId, userId))
    .orderBy(desc(emailConsent.id))
    .limit(1);

  return consent;
};

export const insertConsent = async (
  consent: Pick<
    EmailConsent,
    "userId" | "isGranted" | "email" | "source" | "textVersion"
  >,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor.insert(emailConsent).values(consent);
};
