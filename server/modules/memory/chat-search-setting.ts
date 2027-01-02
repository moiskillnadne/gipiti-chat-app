import { and, eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { memory } from "@/server/db/schema";
import {
  ensureMemory,
  findMemory,
} from "@/server/modules/memory/queries/memories";

/**
 * Whether the model may look into the user's past chats. One setting for the
 * account, on its account memory row; no row means on.
 */
export const isChatSearchEnabledForUser = async (
  userId: string
): Promise<boolean> =>
  (await findMemory({ userId, projectId: null }))?.isChatSearchEnabled ?? true;

/**
 * Writes the setting and nothing else: `readFrom`, `editedAt` and the chats due
 * for the background pass stay as they are.
 */
export const setChatSearchEnabled = async (
  userId: string,
  isEnabled: boolean
): Promise<void> => {
  const { id } = await ensureMemory({ userId, projectId: null });
  await db
    .update(memory)
    .set({ isChatSearchEnabled: isEnabled })
    .where(and(eq(memory.id, id), eq(memory.userId, userId)));
};
