import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";

export async function saveChat({
  id,
  userId,
  title,
  modelId,
}: {
  id: string;
  userId: string;
  title: string;
  /** The model the chat is bound to from its first turn. */
  modelId: string;
}) {
  try {
    return await db.insert(chat).values({
      id,
      createdAt: new Date(),
      userId,
      title,
      modelId,
    });
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to save chat");
  }
}
