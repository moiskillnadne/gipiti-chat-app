import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

/**
 * Puts the generated title on a new chat, only while the chat still has the
 * placeholder it was created with: a rename made meanwhile stays.
 */
export async function updateChatTitle({
  chatId,
  title,
  placeholderTitle,
}: {
  chatId: string;
  title: string;
  placeholderTitle: string;
}) {
  try {
    return await db
      .update(chat)
      .set({ title })
      .where(and(eq(chat.id, chatId), eq(chat.title, placeholderTitle)));
  } catch (error) {
    // Never the error itself: it quotes the values, and the placeholder is the
    // start of the user's message.
    console.warn(
      "Failed to update chat title",
      chatId,
      describeErrorSafely(error)
    );
  }
}
