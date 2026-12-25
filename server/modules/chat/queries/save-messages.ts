import { and, inArray, isNotNull, sql } from "drizzle-orm";

import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { chat, type DBMessage, message } from "@/server/db/schema";

/** The newest `createdAt` among the messages of each chat. */
const newestMessageTimes = (messages: DBMessage[]): Map<string, Date> => {
  const newest = new Map<string, Date>();
  for (const { chatId, createdAt } of messages) {
    const current = newest.get(chatId);
    if (!current || createdAt > current) {
      newest.set(chatId, createdAt);
    }
  }
  return newest;
};

/**
 * Moves `lastMessageAt` of the project chats among these messages forward, in
 * one statement; a chat without a project is not written. The messages are
 * already stored, so a failure is only logged.
 */
const touchProjectChats = async (messages: DBMessage[]): Promise<void> => {
  const newest = newestMessageTimes(messages);
  const chatIds = [...newest.keys()];
  const savedTimes = sql.join(
    [...newest].map(
      ([chatId, createdAt]) =>
        sql`WHEN ${chatId}::uuid THEN ${sql.param(createdAt, chat.lastMessageAt)}::timestamp`
    ),
    sql` `
  );

  try {
    await db
      .update(chat)
      .set({
        // GREATEST ignores a null, so the first message sets the column.
        lastMessageAt: sql`GREATEST(${chat.lastMessageAt}, CASE ${chat.id} ${savedTimes} END)`,
      })
      .where(and(inArray(chat.id, chatIds), isNotNull(chat.projectId)));
  } catch (error) {
    console.error("Failed to update the last message time of a chat", {
      chatIds,
      error,
    });
  }
};

export async function saveMessages({ messages }: { messages: DBMessage[] }) {
  try {
    await db.insert(message).values(messages).onConflictDoNothing();
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to save messages");
  }
  await touchProjectChats(messages);
}
