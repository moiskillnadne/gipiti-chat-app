import { and, asc, eq, isNull, ne, type SQL } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { chat, memory, memoryFact } from "@/server/db/schema";
import type { FactKind } from "@/server/modules/memory/memory-fact";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { toComparableFact } from "@/server/modules/memory/validate-operations";

/** A fact as its owner sees it. */
export type UserFact = {
  id: string;
  text: string;
  kind: FactKind;
  origin: "chat" | "user";
  /** Null once the chat is gone. */
  sourceChat: { id: string; title: string } | null;
  createdAt: Date;
  updatedAt: Date;
};

const selectFacts = (
  userId: string,
  condition: SQL | undefined,
  executor: DatabaseExecutor
): Promise<UserFact[]> =>
  executor
    .select({
      id: memoryFact.id,
      text: memoryFact.text,
      kind: memoryFact.kind,
      origin: memoryFact.origin,
      sourceChat: { id: chat.id, title: chat.title },
      createdAt: memoryFact.createdAt,
      updatedAt: memoryFact.updatedAt,
    })
    .from(memoryFact)
    .innerJoin(memory, eq(memory.id, memoryFact.memoryId))
    .leftJoin(
      chat,
      and(eq(chat.id, memoryFact.sourceChatId), eq(chat.userId, userId))
    )
    .where(and(eq(memory.userId, userId), condition))
    .orderBy(asc(memoryFact.createdAt), asc(memoryFact.id));

/** The facts of one memory of the user, in their fixed order. */
export const listUserFacts = (
  { userId, projectId }: MemoryScope,
  executor: DatabaseExecutor = db
): Promise<UserFact[]> =>
  selectFacts(
    userId,
    projectId ? eq(memory.projectId, projectId) : isNull(memory.projectId),
    executor
  );

export const getUserFact = async (
  { userId, factId }: { userId: string; factId: string },
  executor: DatabaseExecutor = db
): Promise<UserFact | undefined> => {
  const [fact] = await selectFacts(userId, eq(memoryFact.id, factId), executor);
  return fact;
};

/** The memory a fact of this user is in. */
export const findMemoryOfFact = async (
  { userId, factId }: { userId: string; factId: string },
  executor: DatabaseExecutor
): Promise<{ memoryId: string; projectId: string | null } | undefined> => {
  const [row] = await executor
    .select({ memoryId: memory.id, projectId: memory.projectId })
    .from(memoryFact)
    .innerJoin(memory, eq(memory.id, memoryFact.memoryId))
    .where(and(eq(memoryFact.id, factId), eq(memory.userId, userId)));
  return row;
};

/**
 * What a memory holds besides `exceptFactId`: how many facts, and whether one
 * of them already says `text`.
 */
export const readRoomFor = async (
  {
    memoryId,
    text,
    exceptFactId,
  }: { memoryId: string; text: string; exceptFactId?: string },
  executor: DatabaseExecutor
): Promise<{ factCount: number; isStored: boolean }> => {
  const rows = await executor
    .select({ text: memoryFact.text })
    .from(memoryFact)
    .where(
      and(
        eq(memoryFact.memoryId, memoryId),
        exceptFactId ? ne(memoryFact.id, exceptFactId) : undefined
      )
    );
  const wanted = toComparableFact(text);

  return {
    factCount: rows.length,
    isStored: rows.some((row) => toComparableFact(row.text) === wanted),
  };
};
