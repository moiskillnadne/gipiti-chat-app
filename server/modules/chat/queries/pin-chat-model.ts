import { and, eq, sql } from "drizzle-orm";

import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";

export type PinChatModelResult =
  | { isPinned: true }
  | { isPinned: false; currentModelId: string | null };

/**
 * Binds a chat to a model, but only while its stored model is still the one
 * the caller read (`expectedModelId`, null for a chat from before the binding
 * existed). Two turns that race to pin different models thus end with one
 * winner; the loser gets the stored model back and decides what to do with it.
 */
export async function pinChatModel({
  chatId,
  modelId,
  expectedModelId,
}: {
  chatId: string;
  modelId: string;
  expectedModelId: string | null;
}): Promise<PinChatModelResult> {
  try {
    const updatedRows = await db
      .update(chat)
      .set({ modelId })
      .where(
        and(
          eq(chat.id, chatId),
          sql`${chat.modelId} IS NOT DISTINCT FROM ${expectedModelId}`
        )
      )
      .returning({ id: chat.id });
    if (updatedRows.length > 0) {
      return { isPinned: true };
    }

    const [currentRow] = await db
      .select({ modelId: chat.modelId })
      .from(chat)
      .where(eq(chat.id, chatId));
    return { isPinned: false, currentModelId: currentRow?.modelId ?? null };
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to pin the model of a chat"
    );
  }
}
