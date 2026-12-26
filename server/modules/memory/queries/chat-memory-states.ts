import { and, asc, eq, exists, lte, type SQL } from "drizzle-orm";

import { db } from "@/server/db/connection";
import {
  type ChatMemoryState,
  chatMemoryState,
  memory,
} from "@/server/db/schema";

/**
 * Sets when a chat is read next, and makes its row when there is none. An
 * existing row keeps what was read and from when.
 */
export const upsertDueChat = async ({
  chatId,
  memoryId,
  readFrom,
  dueAt,
}: {
  chatId: string;
  memoryId: string;
  readFrom: Date | null;
  dueAt: Date;
}): Promise<void> => {
  await db
    .insert(chatMemoryState)
    .values({ chatId, memoryId, readFrom, dueAt })
    .onConflictDoUpdate({
      target: [chatMemoryState.chatId, chatMemoryState.memoryId],
      set: { dueAt, attempts: 0 },
    });
};

/** The chats of a memory that are due by now; a later time is left alone. */
const isDueBy = (memoryId: string, now: Date): SQL | undefined =>
  and(eq(chatMemoryState.memoryId, memoryId), lte(chatMemoryState.dueAt, now));

/** The chats of a memory that are due, the longest waiting first. */
export const listDueChats = (
  memoryId: string,
  now: Date
): Promise<ChatMemoryState[]> =>
  db
    .select()
    .from(chatMemoryState)
    .where(isDueBy(memoryId, now))
    .orderBy(asc(chatMemoryState.dueAt), asc(chatMemoryState.chatId));

const isLeaseHeld = (memoryId: string, leaseToken: string): SQL =>
  exists(
    db
      .select({ id: memory.id })
      .from(memory)
      .where(and(eq(memory.id, memoryId), eq(memory.leaseToken, leaseToken)))
  );

/**
 * Moves a chat's due time, unless a new message has moved it since it was read
 * or the memory belongs to another pass now.
 */
export const rescheduleChat = async ({
  state,
  leaseToken,
  dueAt,
  attempts,
}: {
  state: ChatMemoryState & { dueAt: Date };
  leaseToken: string;
  dueAt: Date | null;
  attempts: number;
}): Promise<void> => {
  await db
    .update(chatMemoryState)
    .set({ dueAt, attempts })
    .where(
      and(
        eq(chatMemoryState.chatId, state.chatId),
        eq(chatMemoryState.memoryId, state.memoryId),
        eq(chatMemoryState.dueAt, state.dueAt),
        isLeaseHeld(state.memoryId, leaseToken)
      )
    );
};

/** Nothing that was due is read until a new message or move. */
export const clearDueChats = async (
  memoryId: string,
  now: Date
): Promise<void> => {
  await db
    .update(chatMemoryState)
    .set({ dueAt: null })
    .where(isDueBy(memoryId, now));
};

/** What is due now waits until `dueAt`; nothing counts as a failure. */
export const postponeDueChats = async (
  memoryId: string,
  now: Date,
  dueAt: Date
): Promise<void> => {
  await db.update(chatMemoryState).set({ dueAt }).where(isDueBy(memoryId, now));
};
