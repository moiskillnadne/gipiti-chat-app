import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { memory, memoryFact } from "@/server/db/schema";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import {
  lockChats,
  lockFactWritesOfUser,
  lockScopes,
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
    // The row is made when missing: `read_from` must be kept somewhere.
    const ids = await lockScopes([scope], tx);
    if (!ids) {
      return { status: "project_not_found" };
    }
    const [memoryId] = ids;
    await lockChats(
      tx
        .select({ chatId: memoryFact.sourceChatId })
        .from(memoryFact)
        .where(eq(memoryFact.memoryId, memoryId)),
      tx
    );
    await tx.delete(memoryFact).where(eq(memoryFact.memoryId, memoryId));
    await tx
      .update(memory)
      .set({ readFrom: new Date() })
      .where(eq(memory.id, memoryId));
    await markMemoriesEdited([memoryId], tx);

    return { status: "cleared" };
  });
