import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import { extractOwnBlobUrls } from "@/server/modules/uploads/blob-urls";
import { queueBlobDeletions } from "@/server/modules/uploads/queries/blob-deletions";
import {
  BLOB_DELETION_DELAY_MS,
  REPLACED_MESSAGE_BLOB_DELAY_MS,
} from "@/server/modules/uploads/upload-windows";

/**
 * For an answer that will never be stored (its turn was superseded, or its
 * chat was deleted while it ran): the files it made go to the deletion queue,
 * which still checks that nothing refers to them. While the chat is there they
 * wait as long as the files of a replaced message; with `onlyIfChatIsGone` a
 * save that failed for another reason keeps them. Never throws.
 */
export const queueUnsavedMessageBlobs = async ({
  userId,
  chatId,
  values,
  onlyIfChatIsGone = false,
}: {
  userId: string;
  chatId: string;
  values: unknown;
  onlyIfChatIsGone?: boolean;
}): Promise<void> => {
  try {
    const storeHost = resolveOwnBlobHost();
    const urls = storeHost ? extractOwnBlobUrls(values, storeHost) : [];
    if (urls.length === 0) {
      return;
    }
    const found = await db
      .select({ id: chat.id })
      .from(chat)
      .where(eq(chat.id, chatId));
    const isChatGone = found.length === 0;
    if (onlyIfChatIsGone && !isChatGone) {
      return;
    }

    await queueBlobDeletions(
      urls.map((url) => ({ userId, url })),
      db,
      isChatGone ? BLOB_DELETION_DELAY_MS : REPLACED_MESSAGE_BLOB_DELAY_MS
    );
  } catch (error) {
    console.error(
      "[blob-deletion] files of an unsaved answer were not queued",
      { chatId },
      error
    );
  }
};
