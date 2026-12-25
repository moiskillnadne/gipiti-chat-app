import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";

export async function saveChat({
  id,
  userId,
  title,
  modelId,
  projectId,
}: {
  id: string;
  userId: string;
  title: string;
  /** The model the chat is bound to from its first turn. */
  modelId: string;
  /** The project the chat is bound to; the caller has checked its owner. */
  projectId?: string;
}) {
  try {
    return await db.insert(chat).values({
      id,
      createdAt: new Date(),
      userId,
      title,
      modelId,
      projectId,
    });
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to save chat");
  }
}
