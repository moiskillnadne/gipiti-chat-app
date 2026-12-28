import { and, eq, gte, inArray } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { chat, message, vote } from "@/server/db/schema";
import { queueBlobsOfMessages } from "@/server/modules/uploads/queries/blob-deletions";
import { REPLACED_MESSAGE_BLOB_DELAY_MS } from "@/server/modules/uploads/upload-windows";

export async function deleteMessagesByChatIdAfterTimestamp({
  chatId,
  timestamp,
}: {
  chatId: string;
  timestamp: Date;
}) {
  try {
    return await db.transaction(async (tx) => {
      // The same lock order as the other deletes of a chat's messages.
      await tx
        .select({ id: chat.id })
        .from(chat)
        .where(eq(chat.id, chatId))
        .for("update");
      const messagesToDelete = await tx
        .select({ id: message.id })
        .from(message)
        .where(
          and(eq(message.chatId, chatId), gte(message.createdAt, timestamp))
        );

      const messageIds = messagesToDelete.map(
        (currentMessage) => currentMessage.id
      );
      if (messageIds.length === 0) {
        return;
      }

      const isDeleted = and(
        eq(message.chatId, chatId),
        inArray(message.id, messageIds)
      );
      await queueBlobsOfMessages(isDeleted, tx, REPLACED_MESSAGE_BLOB_DELAY_MS);
      await tx
        .delete(vote)
        .where(
          and(eq(vote.chatId, chatId), inArray(vote.messageId, messageIds))
        );

      return await tx.delete(message).where(isDeleted);
    });
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to delete messages by chat id after timestamp"
    );
  }
}
