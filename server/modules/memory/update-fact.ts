import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { memoryFact } from "@/server/db/schema";
import { checkFactText } from "@/server/modules/memory/check-fact-text";
import type {
  FactRefusal,
  WrittenFact,
} from "@/server/modules/memory/fact-results";
import { MAX_FACTS_PER_PROJECT } from "@/server/modules/memory/memory-config";
import {
  findMemoryOfFact,
  getUserFact,
  readRoomFor,
  type UserFact,
} from "@/server/modules/memory/queries/user-facts";
import {
  lockFactWritesOfUser,
  lockScopes,
  markMemoriesEdited,
} from "@/server/modules/memory/queries/user-writes";

export type UpdateFactResult =
  | WrittenFact
  | FactRefusal
  | { status: "fact_not_found" }
  /** The project to move to is not there or is another user's. */
  | { status: "project_not_found" };

export type UpdateFactInput = {
  userId: string;
  factId: string;
  text?: string;
  /** Absent: it stays. Null: to the account memory. */
  projectId?: string | null;
};

/**
 * Changes the text of a fact, moves it, or both. A real change makes it the
 * user's own, with no source: the extraction never changes it again, and it
 * cannot lose its source.
 */
export const updateFact = async ({
  userId,
  factId,
  text: input,
  projectId,
}: UpdateFactInput): Promise<UpdateFactResult> => {
  const newText = input === undefined ? undefined : checkFactText(input);
  if (newText === null) {
    return { status: "invalid_text" };
  }

  return await db.transaction(async (tx): Promise<UpdateFactResult> => {
    await lockFactWritesOfUser(userId, tx);
    const source = await findMemoryOfFact({ userId, factId }, tx);
    if (!source) {
      return { status: "fact_not_found" };
    }
    const targetProjectId =
      projectId === undefined ? source.projectId : projectId;
    const isMoved = targetProjectId !== source.projectId;
    const sourceScope = { userId, projectId: source.projectId };
    const ids = await lockScopes(
      isMoved
        ? [sourceScope, { userId, projectId: targetProjectId }]
        : [sourceScope],
      tx
    );
    // Read again under the locks: a pass may have removed it meanwhile.
    const fact = await getUserFact({ userId, factId }, tx);
    if (!fact) {
      return { status: "fact_not_found" };
    }
    if (!ids) {
      return { status: "project_not_found" };
    }
    const [sourceId, targetId = sourceId] = ids;
    const text = newText ?? fact.text;
    if (!isMoved && text === fact.text) {
      return { status: "ok", fact };
    }
    const room = await readRoomFor(
      { memoryId: targetId, text, exceptFactId: factId },
      tx
    );
    if (room.isStored) {
      return { status: "fact_exists" };
    }
    if (isMoved && room.factCount >= MAX_FACTS_PER_PROJECT) {
      return { status: "memory_full", limit: MAX_FACTS_PER_PROJECT };
    }
    await tx
      .update(memoryFact)
      .set({
        memoryId: targetId,
        text,
        origin: "user",
        sourceChatId: null,
        sourceMessageId: null,
        updatedAt: new Date(),
      })
      .where(eq(memoryFact.id, factId));
    await markMemoriesEdited([sourceId, targetId], tx);
    const written = await getUserFact({ userId, factId }, tx);

    return { status: "ok", fact: written as UserFact };
  });
};
