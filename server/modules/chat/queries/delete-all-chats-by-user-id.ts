import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { deleteChatRowsOfUser } from "@/server/modules/chat/queries/delete-chat-rows";

export async function deleteAllChatsByUserId({ userId }: { userId: string }) {
  try {
    return await db.transaction(async (tx) => ({
      deletedCount: await deleteChatRowsOfUser({ userId }, tx),
    }));
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to delete all chats by user id"
    );
  }
}
