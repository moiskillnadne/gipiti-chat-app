import { and, asc, eq, inArray } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

/** Full rows of the given messages of one chat, in creation order. */
export async function getMessagesByIdsInChat({
  chatId,
  ids,
}: {
  chatId: string;
  ids: string[];
}) {
  if (ids.length === 0) {
    return [];
  }
  try {
    return await db
      .select()
      .from(message)
      .where(and(eq(message.chatId, chatId), inArray(message.id, ids)))
      .orderBy(asc(message.createdAt));
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to get messages by ids"
    );
  }
}
