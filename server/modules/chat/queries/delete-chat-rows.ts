import { asc, eq, inArray } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Chat, chat, message, stream, vote } from "@/server/db/schema";
import { forgetDeletedChat } from "@/server/modules/chat-search/forget-deleted-chat";
import { queueBlobsOfMessages } from "@/server/modules/uploads/queries/blob-deletions";

/**
 * Deletes a chat and what hangs on it: votes, messages, streams, then the
 * chat, and returns the deleted row. The files its messages name go to the
 * deletion queue. Does not check who owns it; the service does that first. Run
 * it in a transaction (pass it as `executor`): half a chat must never be left behind.
 */
export const deleteChatRows = async (
  { chatId }: { chatId: string },
  executor: DatabaseExecutor = db
): Promise<Chat | undefined> => {
  // No message can be added while the chat row is locked.
  const [locked] = await executor
    .select({ id: chat.id, userId: chat.userId })
    .from(chat)
    .where(eq(chat.id, chatId))
    .for("update");
  // The user's other chats may store what was read from this one. Deleting
  // every chat of the user (below) leaves no such chat.
  if (locked) {
    await forgetDeletedChat({ userId: locked.userId, chatId }, executor);
  }
  await queueBlobsOfMessages(eq(message.chatId, chatId), executor);

  await executor.delete(vote).where(eq(vote.chatId, chatId));
  await executor.delete(message).where(eq(message.chatId, chatId));
  await executor.delete(stream).where(eq(stream.chatId, chatId));
  const [deleted] = await executor
    .delete(chat)
    .where(eq(chat.id, chatId))
    .returning();

  return deleted;
};

/**
 * Deletes every chat of a user, with votes, messages and streams, and says
 * how many chats went.
 *
 * The chat rows are locked FIRST, in id order, and only then their children
 * are deleted. Every other write on a chat (delete one, vote, delete
 * trailing messages) also locks its chat row before it touches a child, so
 * all of them take locks in the same order and cannot deadlock: deleting the
 * children first and the chats last would let a concurrent writer hold chat X
 * and wait for a child this call has deleted while this call waits for X.
 * The fixed id order keeps two delete-alls from waiting on each other.
 *
 * Deleting a project is the exception: `ON DELETE SET NULL` updates its chats
 * in no fixed order, so a project deleted at the same moment can deadlock with
 * this call. Postgres then aborts one of the two (40P01) and rolls it back.
 * Moving a chat (`move-chat.ts`) locks a project before the chat.
 *
 * The children are named by a subquery, not a list of ids, so a user with
 * very many chats cannot exceed the parameter limit.
 */
export const deleteChatRowsOfUser = async (
  {
    userId,
    isStrictQueueing = false,
  }: {
    userId: string;
    /** A file that cannot be queued fails the delete (account deletion). */
    isStrictQueueing?: boolean;
  },
  executor: DatabaseExecutor = db
): Promise<number> => {
  await executor
    .select({ id: chat.id })
    .from(chat)
    .where(eq(chat.userId, userId))
    .orderBy(asc(chat.id))
    .for("update");

  const userChatIds = executor
    .select({ id: chat.id })
    .from(chat)
    .where(eq(chat.userId, userId));

  await queueBlobsOfMessages(eq(chat.userId, userId), executor, undefined, {
    isStrict: isStrictQueueing,
  });
  await executor.delete(vote).where(inArray(vote.chatId, userChatIds));
  await executor.delete(message).where(inArray(message.chatId, userChatIds));
  await executor.delete(stream).where(inArray(stream.chatId, userChatIds));
  const deletedChats = await executor
    .delete(chat)
    .where(eq(chat.userId, userId))
    .returning({ id: chat.id });

  return deletedChats.length;
};
