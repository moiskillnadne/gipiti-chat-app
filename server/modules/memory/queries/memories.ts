import { and, eq, isNull, type SQL } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Memory, memory } from "@/server/db/schema";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";

const isOfScope = ({ userId, projectId }: MemoryScope): SQL | undefined =>
  and(
    eq(memory.userId, userId),
    projectId ? eq(memory.projectId, projectId) : isNull(memory.projectId)
  );

export const findMemory = async (
  scope: MemoryScope,
  executor: DatabaseExecutor = db
): Promise<Memory | undefined> => {
  const [row] = await executor.select().from(memory).where(isOfScope(scope));
  return row;
};

/** The row of this memory, made now when there is none. */
export const ensureMemory = async (
  scope: MemoryScope,
  executor: DatabaseExecutor = db
): Promise<Memory> => {
  await executor.insert(memory).values(scope).onConflictDoNothing();
  const row = await findMemory(scope, executor);
  if (!row) {
    throw new Error("The memory row is missing after its insert");
  }
  return row;
};

export const getMemoryById = async (
  memoryId: string
): Promise<Memory | undefined> => {
  const [row] = await db.select().from(memory).where(eq(memory.id, memoryId));
  return row;
};
