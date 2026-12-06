import { and, eq, sql } from "drizzle-orm";

import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";

/**
 * - `pinned`: the chat now holds the model;
 * - `lost`: the chat exists but holds another model than the caller expected
 *   (another turn pinned it first); `currentModelId` is what it holds, null
 *   for a chat with no model;
 * - `missing`: there is no such chat any more (deleted after it was read).
 */
export type PinChatModelResult =
  | { status: "pinned" }
  | { status: "lost"; currentModelId: string | null }
  | { status: "missing" };

/**
 * Binds a chat to a model, but only while its stored model is still the one
 * the caller read (`expectedModelId`, null for a chat from before the binding
 * existed). Two turns that race to pin different models thus end with one
 * winner; the loser gets the stored model back and decides what to do with it.
 * A chat that no longer exists is told apart from a lost race.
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
      return { status: "pinned" };
    }

    const [currentRow] = await db
      .select({ modelId: chat.modelId })
      .from(chat)
      .where(eq(chat.id, chatId));
    if (!currentRow) {
      return { status: "missing" };
    }
    return { status: "lost", currentModelId: currentRow.modelId };
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to pin the model of a chat"
    );
  }
}
