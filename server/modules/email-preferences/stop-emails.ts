import { db } from "@/server/db/connection";
import type { EmailStopReason } from "@/server/db/schema";
import { lockLettersAccount } from "@/server/modules/email-preferences/queries/account";
import {
  findLatestConsent,
  insertConsent,
} from "@/server/modules/email-preferences/queries/consents";
import { upsertStop } from "@/server/modules/email-preferences/queries/email-state";

/**
 * Stops letters 2-5 for good (a spam complaint, a dead address) and withdraws
 * the consent if there is one. A repeat does nothing. A deleted account has
 * nothing left to stop.
 */
export const stopEmails = async ({
  userId,
  reason,
}: {
  userId: string;
  reason: EmailStopReason;
}): Promise<void> => {
  await db.transaction(async (tx) => {
    const account = await lockLettersAccount(userId, tx);
    if (!account || account.deletedAt) {
      return;
    }

    await upsertStop({ userId, reason }, tx);

    const latest = await findLatestConsent(userId, tx);
    if (!latest?.isGranted) {
      return;
    }

    await insertConsent(
      {
        userId,
        isGranted: false,
        email: account.email,
        source: reason,
        textVersion: null,
      },
      tx
    );
  });
};
