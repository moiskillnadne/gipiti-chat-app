import { and, eq, inArray, notInArray } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chat, type DBMessage, message, vote } from "@/server/db/schema";
import {
  insertMessages,
  touchProjectChats,
} from "@/server/modules/chat/queries/save-messages";
import { queueBlobsOfMessages } from "@/server/modules/uploads/queries/blob-deletions";
import { REPLACED_MESSAGE_BLOB_DELAY_MS } from "@/server/modules/uploads/upload-windows";

/**
 * Saves a new answer and removes the answers it replaces, with their votes, in
 * ONE transaction: if either half fails, the old answers stay. Only assistant
 * messages of this chat named in `replacedIds` go, never one being saved. Their
 * files are queued for deletion like those of an edited message.
 */
export const saveReplacingAnswers = async ({
  chatId,
  messages,
  replacedIds,
}: {
  chatId: string;
  messages: DBMessage[];
  replacedIds: string[];
}): Promise<void> => {
  await db.transaction(async (tx) => {
    // The same lock order as the other deletes of a chat's messages.
    await tx
      .select({ id: chat.id })
      .from(chat)
      .where(eq(chat.id, chatId))
      .for("update");
    await insertMessages(messages, tx);

    const isReplaced = and(
      eq(message.chatId, chatId),
      eq(message.role, "assistant"),
      inArray(message.id, replacedIds),
      notInArray(
        message.id,
        messages.map(({ id }) => id)
      )
    );
    await queueBlobsOfMessages(isReplaced, tx, REPLACED_MESSAGE_BLOB_DELAY_MS);
    await tx
      .delete(vote)
      .where(
        and(
          eq(vote.chatId, chatId),
          inArray(
            vote.messageId,
            tx.select({ id: message.id }).from(message).where(isReplaced)
          )
        )
      );
    await tx.delete(message).where(isReplaced);
  });
  await touchProjectChats(messages);
};
