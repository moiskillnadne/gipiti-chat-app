import { asc, eq } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

export type MessageOutline = { id: string; role: string; createdAt: Date };

/**
 * The chat's messages without their content (no `parts`), in the order of
 * `getMessagesByChatId`: for a decision that needs only who sent what and when.
 */
export async function getMessageOutlineByChatId({
  chatId,
}: {
  chatId: string;
}): Promise<MessageOutline[]> {
  try {
    return await db
      .select({
        id: message.id,
        role: message.role,
        createdAt: message.createdAt,
      })
      .from(message)
      .where(eq(message.chatId, chatId))
      .orderBy(asc(message.createdAt));
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to get the message outline by chat id"
    );
  }
}
