import { db } from "@/server/db/connection";
import { memoryFact } from "@/server/db/schema";
import { checkFactText } from "@/server/modules/memory/check-fact-text";
import type {
  FactRefusal,
  WrittenFact,
} from "@/server/modules/memory/fact-results";
import { MAX_FACTS_PER_PROJECT } from "@/server/modules/memory/memory-config";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import {
  getUserFact,
  readRoomFor,
  type UserFact,
} from "@/server/modules/memory/queries/user-facts";
import {
  lockFactWritesOfUser,
  lockScopes,
  markMemoriesEdited,
} from "@/server/modules/memory/queries/user-writes";

export type AddFactResult =
  | WrittenFact
  | FactRefusal
  | { status: "project_not_found" };

/**
 * A fact in the user's own words. No model is called and nothing is filtered:
 * what a user writes about themself is theirs to write. The switch of the
 * memory does not apply, it only stops reading chats.
 */
export const addFact = async (
  scope: MemoryScope,
  input: string
): Promise<AddFactResult> => {
  const text = checkFactText(input);
  if (text === null) {
    return { status: "invalid_text" };
  }

  return await db.transaction(async (tx): Promise<AddFactResult> => {
    await lockFactWritesOfUser(scope.userId, tx);
    const ids = await lockScopes([scope], tx);
    if (!ids) {
      return { status: "project_not_found" };
    }
    const [memoryId] = ids;
    const room = await readRoomFor({ memoryId, text }, tx);
    if (room.isStored) {
      return { status: "fact_exists" };
    }
    if (room.factCount >= MAX_FACTS_PER_PROJECT) {
      return { status: "memory_full", limit: MAX_FACTS_PER_PROJECT };
    }
    const now = new Date();
    const [{ id }] = await tx
      .insert(memoryFact)
      .values({
        memoryId,
        text,
        kind: "fact",
        origin: "user",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: memoryFact.id });
    await markMemoriesEdited([memoryId], tx);
    const fact = await getUserFact({ userId: scope.userId, factId: id }, tx);

    return { status: "ok", fact: fact as UserFact };
  });
};
