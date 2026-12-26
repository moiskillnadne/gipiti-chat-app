/**
 * The locks and the mark of the user's own writes of facts. The order is the
 * one `apply-operations.ts` follows: projects, then memories, then facts.
 */
import { asc, eq, inArray, type SQLWrapper, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { chat, memory, project } from "@/server/db/schema";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { ensureMemory } from "@/server/modules/memory/queries/memories";

/**
 * One write of facts per account at a time, held to the end of the
 * transaction: a fact then stays in the memory it was found in. A pass does
 * not take it.
 */
export const lockFactWritesOfUser = async (
  userId: string,
  tx: DatabaseExecutor
): Promise<void> => {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`memory-facts:${userId}`}, 0))`
  );
};

/** Account first, then projects by id. */
const compareScopes = (first: MemoryScope, second: MemoryScope): number =>
  (first.projectId ?? "").localeCompare(second.projectId ?? "");

/**
 * Keeps the projects of these scopes from being deleted until the transaction
 * ends. False when one is not there or is another user's.
 */
export const lockProjectsOfScopes = async (
  scopes: readonly MemoryScope[],
  tx: DatabaseExecutor
): Promise<boolean> => {
  for (const { userId, projectId } of [...scopes].sort(compareScopes)) {
    if (projectId === null) {
      continue;
    }
    const [owned] = await tx
      .select({ userId: project.userId })
      .from(project)
      .where(eq(project.id, projectId))
      .for("share");
    if (owned?.userId !== userId) {
      return false;
    }
  }
  return true;
};

export const lockMemories = async (
  memoryIds: readonly string[],
  tx: DatabaseExecutor
): Promise<void> => {
  await tx
    .select({ id: memory.id })
    .from(memory)
    .where(inArray(memory.id, [...memoryIds]))
    .orderBy(asc(memory.id))
    .for("no key update");
};

/**
 * Keeps these chats from being deleted until the transaction ends. Chats come
 * before facts in the lock order: a chat deletion empties `source_chat_id` of
 * the facts and removes the state rows, so a write of many of them that did
 * not wait here would deadlock with it. By id, as "delete all chats" locks.
 */
export const lockChats = async (
  chatIds: SQLWrapper,
  tx: DatabaseExecutor
): Promise<void> => {
  await tx
    .select({ id: chat.id })
    .from(chat)
    .where(inArray(chat.id, chatIds))
    .orderBy(asc(chat.id))
    .for("key share");
};

/**
 * The memory ids of these scopes in the given order, their rows made when
 * missing and locked. Null when a project is not the user's.
 */
export const lockScopes = async (
  scopes: readonly MemoryScope[],
  tx: DatabaseExecutor
): Promise<string[] | null> => {
  if (!(await lockProjectsOfScopes(scopes, tx))) {
    return null;
  }
  const idByProject = new Map<string | null, string>();
  // Rows are made in one order, so that two writers cannot wait for each other.
  for (const scope of [...scopes].sort(compareScopes)) {
    idByProject.set(scope.projectId, (await ensureMemory(scope, tx)).id);
  }
  await lockMemories([...idByProject.values()], tx);
  return scopes.map(({ projectId }) => idByProject.get(projectId) as string);
};

/**
 * Marks the memories as changed by the user. Each value differs from the one
 * before it, even within one millisecond: readers compare for equality.
 */
export const markMemoriesEdited = async (
  memoryIds: readonly string[],
  tx: DatabaseExecutor
): Promise<void> => {
  const now = sql.param(new Date(), memory.editedAt);
  await tx
    .update(memory)
    .set({
      editedAt: sql`GREATEST(${now}, ${memory.editedAt} + interval '1 millisecond')`,
    })
    .where(inArray(memory.id, [...memoryIds]));
};
