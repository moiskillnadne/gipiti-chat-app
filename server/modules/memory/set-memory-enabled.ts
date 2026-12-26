import { and, eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chatMemoryState, memory } from "@/server/db/schema";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { ensureMemory } from "@/server/modules/memory/queries/memories";

/**
 * Turns remembering on or off. The facts stay either way. Off: nothing is due.
 * On again: `readFrom` of the memory moves to now, so nothing written while it
 * was off is ever read, whichever chat it is in and however far that chat had
 * been read.
 */
export const setMemoryEnabled = async (
  scope: MemoryScope,
  isEnabled: boolean
): Promise<void> => {
  await db.transaction(async (tx) => {
    const { id } = await ensureMemory(scope, tx);
    await tx
      .update(memory)
      .set({ isEnabled, ...(isEnabled && { readFrom: new Date() }) })
      .where(and(eq(memory.id, id), eq(memory.isEnabled, !isEnabled)));
    if (!isEnabled) {
      await tx
        .update(chatMemoryState)
        .set({ dueAt: null })
        .where(eq(chatMemoryState.memoryId, id));
    }
  });
};
