import { and, eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chatMemoryState, memory } from "@/server/db/schema";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import {
  lockChats,
  lockProjectsOfScopes,
} from "@/server/modules/memory/queries/user-writes";

/**
 * Turns remembering on or off. The facts stay either way. Off: nothing is due.
 * On again: `readFrom` of the memory moves to now, so nothing written while it
 * was off is ever read, whichever chat it is in and however far that chat had
 * been read. False when the project is not there or is another user's.
 */
export const setMemoryEnabled = async (
  scope: MemoryScope,
  isEnabled: boolean
): Promise<boolean> =>
  db.transaction(async (tx) => {
    // First, so that a project deleted meanwhile is "not found", not an error.
    if (!(await lockProjectsOfScopes([scope], tx))) {
      return false;
    }
    const { id } = await ensureMemory(scope, tx);
    await tx
      .update(memory)
      .set({ isEnabled, ...(isEnabled && { readFrom: new Date() }) })
      .where(and(eq(memory.id, id), eq(memory.isEnabled, !isEnabled)));
    if (!isEnabled) {
      await lockChats(
        tx
          .select({ chatId: chatMemoryState.chatId })
          .from(chatMemoryState)
          .where(eq(chatMemoryState.memoryId, id)),
        tx
      );
      await tx
        .update(chatMemoryState)
        .set({ dueAt: null })
        .where(eq(chatMemoryState.memoryId, id));
    }
    return true;
  });
