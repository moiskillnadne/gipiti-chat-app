import { db } from "@/server/db/connection";
import { lockLettersAccount } from "@/server/modules/email-preferences/queries/account";
import { upsertBannerClosed } from "@/server/modules/email-preferences/queries/email-state";

/** The consent banner of the chat is not shown again, on any device. */
export const closeBanner = async (userId: string): Promise<void> => {
  await db.transaction(async (tx) => {
    const account = await lockLettersAccount(userId, tx);
    if (!account || account.deletedAt) {
      return;
    }

    await upsertBannerClosed(userId, tx);
  });
};
