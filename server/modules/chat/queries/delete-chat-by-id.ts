import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { deleteChatRows } from "@/server/modules/chat/queries/delete-chat-rows";

export async function deleteChatById({ id }: { id: string }) {
  try {
    return await db.transaction(
      async (tx) => await deleteChatRows({ chatId: id }, tx)
    );
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to delete chat by id"
    );
  }
}
