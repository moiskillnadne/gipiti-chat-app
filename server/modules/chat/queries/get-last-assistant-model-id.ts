import { and, desc, eq, isNotNull } from "drizzle-orm";

import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

/**
 * The model of the newest assistant message of a chat that recorded one, or
 * null when there is none. Served by `message_v2_chat_created_idx (chatId,
 * createdAt)`. The chat's owner is not checked here; the caller asks only
 * about a chat it has found to be the caller's own.
 */
export async function getLastAssistantModelId({
  chatId,
}: {
  chatId: string;
}): Promise<string | null> {
  try {
    const [row] = await db
      .select({ modelId: message.modelId })
      .from(message)
      .where(
        and(
          eq(message.chatId, chatId),
          eq(message.role, "assistant"),
          isNotNull(message.modelId)
        )
      )
      .orderBy(desc(message.createdAt))
      .limit(1);

    return row?.modelId ?? null;
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to get the last assistant model of a chat"
    );
  }
}
