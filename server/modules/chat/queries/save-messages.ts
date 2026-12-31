import { and, inArray, isNotNull, sql } from "drizzle-orm";

import { ChatSDKError } from "@/lib/errors";
import { type DatabaseExecutor, db } from "@/server/db/connection";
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
export const touchProjectChats = async (
  messages: DBMessage[]
): Promise<void> => {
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

/** The insert alone, for a transaction: call `touchProjectChats` after it. */
export const insertMessages = async (
  messages: DBMessage[],
  executor: DatabaseExecutor = db
): Promise<void> => {
  try {
    await executor.insert(message).values(messages).onConflictDoNothing();
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to save messages");
  }
};

/**
 * Inserts one message unless its id is taken, in any chat. The answer is what
 * the database did, so of two requests at once exactly one gets `true`. Call
 * `touchProjectChats` after it.
 */
export const insertNewMessage = async (
  newMessage: DBMessage,
  executor: DatabaseExecutor = db
): Promise<boolean> => {
  try {
    const inserted = await executor
      .insert(message)
      .values(newMessage)
      .onConflictDoNothing()
      .returning({ id: message.id });
    return inserted.length > 0;
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to save messages");
  }
};

export async function saveMessages({ messages }: { messages: DBMessage[] }) {
  await insertMessages(messages);
  await touchProjectChats(messages);
}
