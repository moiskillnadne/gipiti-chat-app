import { and, eq } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

/**
 * The stored `createdAt` of one message of a chat, or `undefined` when the
 * chat has no such message. Selects the one column, so a long user message is
 * not loaded to answer "was it re-saved?".
 */
export async function getMessageCreatedAt({
  id,
  chatId,
}: {
  id: string;
  chatId: string;
}): Promise<Date | undefined> {
  try {
    const [row] = await db
      .select({ createdAt: message.createdAt })
      .from(message)
      .where(and(eq(message.id, id), eq(message.chatId, chatId)));

    return row?.createdAt;
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to get message creation time"
    );
  }
}
