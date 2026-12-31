import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

/**
 * The model's answer with this id in this chat, or null: no such message, a
 * message of another chat, or one the model did not write. The caller checks
 * who owns the chat.
 */
export const getAnswerOfChat = async (
  { chatId, messageId }: { chatId: string; messageId: string },
  executor: DatabaseExecutor = db
): Promise<{ modelId: string | null } | null> => {
  const [row] = await executor
    .select({ modelId: message.modelId })
    .from(message)
    .where(
      and(
        eq(message.id, messageId),
        eq(message.chatId, chatId),
        eq(message.role, "assistant")
      )
    )
    .limit(1);

  return row ?? null;
};
