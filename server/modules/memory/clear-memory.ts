import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { memory, memoryFact } from "@/server/db/schema";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { findMemory } from "@/server/modules/memory/queries/memories";
import {
  lockFactWritesOfUser,
  lockMemories,
  lockProjectsOfScopes,
  markMemoriesEdited,
} from "@/server/modules/memory/queries/user-writes";

export type ClearMemoryResult =
  | { status: "cleared" }
  | { status: "project_not_found" };

/**
 * Deletes every fact of one memory. `read_from` moves to now, so that nothing
 * written before is read into it again, not even by a pass that is running or
 * a chat that was still waiting to be read.
 */
export const clearMemory = (scope: MemoryScope): Promise<ClearMemoryResult> =>
  db.transaction(async (tx): Promise<ClearMemoryResult> => {
    await lockFactWritesOfUser(scope.userId, tx);
    if (!(await lockProjectsOfScopes([scope], tx))) {
      return { status: "project_not_found" };
    }
    const row = await findMemory(scope, tx);
    // No row: nothing is stored and nothing is waiting to be read.
    if (!row) {
      return { status: "cleared" };
    }
    await lockMemories([row.id], tx);
    await tx.delete(memoryFact).where(eq(memoryFact.memoryId, row.id));
    await tx
      .update(memory)
      .set({ readFrom: new Date() })
      .where(eq(memory.id, row.id));
    await markMemoriesEdited([row.id], tx);

    return { status: "cleared" };
  });
