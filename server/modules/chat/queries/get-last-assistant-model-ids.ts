import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

/**
 * `getLastAssistantModelId` for many chats at once, in one query: a chat with
 * no assistant message that recorded a model has no entry. The chats' owner is
 * not checked here.
 */
export const getLastAssistantModelIds = async (
  chatIds: string[]
): Promise<Map<string, string>> => {
  if (chatIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .selectDistinctOn([message.chatId], {
      chatId: message.chatId,
      modelId: message.modelId,
    })
    .from(message)
    .where(
      and(
        inArray(message.chatId, chatIds),
        eq(message.role, "assistant"),
        isNotNull(message.modelId)
      )
    )
    .orderBy(message.chatId, desc(message.createdAt));

  return new Map(
    rows.flatMap(({ chatId, modelId }) =>
      modelId ? [[chatId, modelId] as const] : []
    )
  );
};
