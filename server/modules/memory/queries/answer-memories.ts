import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { memory, memoryFact } from "@/server/db/schema";

export type AnswerMemoryRow = {
  id: string;
  /** Null is the account memory. */
  projectId: string | null;
  editedAt: Date | null;
  isEnabled: boolean;
};

/** The memories a turn answers with: the account's and the project's. */
export const listAnswerMemories = (
  userId: string,
  projectId: string | null
): Promise<AnswerMemoryRow[]> =>
  db
    .select({
      id: memory.id,
      projectId: memory.projectId,
      editedAt: memory.editedAt,
      isEnabled: memory.isEnabled,
    })
    .from(memory)
    .where(
      and(
        eq(memory.userId, userId),
        projectId
          ? or(isNull(memory.projectId), eq(memory.projectId, projectId))
          : isNull(memory.projectId)
      )
    );

/** The facts of these memories of the user, in their fixed order. */
export const listAnswerFacts = (
  userId: string,
  memoryIds: string[]
): Promise<{ memoryId: string; kind: string; text: string }[]> =>
  db
    .select({
      memoryId: memoryFact.memoryId,
      kind: memoryFact.kind,
      text: memoryFact.text,
    })
    .from(memoryFact)
    .innerJoin(memory, eq(memoryFact.memoryId, memory.id))
    .where(
      and(eq(memory.userId, userId), inArray(memoryFact.memoryId, memoryIds))
    )
    .orderBy(asc(memoryFact.createdAt), asc(memoryFact.id));
