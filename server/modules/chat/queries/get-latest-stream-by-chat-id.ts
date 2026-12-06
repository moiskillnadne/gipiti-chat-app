import { desc, eq } from "drizzle-orm";
import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { stream } from "@/server/db/schema";

export type LatestChatStream = { id: string; createdAt: Date };

/** The newest stream row of a chat (written at the start of every turn). */
export async function getLatestStreamByChatId({
  chatId,
}: {
  chatId: string;
}): Promise<LatestChatStream | null> {
  try {
    const [latest] = await db
      .select({ id: stream.id, createdAt: stream.createdAt })
      .from(stream)
      .where(eq(stream.chatId, chatId))
      .orderBy(desc(stream.createdAt))
      .limit(1);

    return latest ?? null;
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to get the latest stream by chat id"
    );
  }
}
