import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { stream } from "@/server/db/schema";

export async function createStreamId({
  streamId,
  chatId,
  createdAt = new Date(),
}: {
  streamId: string;
  chatId: string;
  /** Pass the turn's message time so the row is never older than the message. */
  createdAt?: Date;
}) {
  try {
    await db.insert(stream).values({ id: streamId, chatId, createdAt });
  } catch (_error) {
    throw new ChatSDKError(
      "bad_request:database",
      "Failed to create stream id"
    );
  }
}
