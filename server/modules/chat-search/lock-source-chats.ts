import { and, eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { chat, type DBMessage } from "@/server/db/schema";
import {
  collectSourceChatIds,
  removeChatsFromParts,
} from "@/server/modules/chat-search/stored-sources";

/**
 * For saving an answer that stores text of other chats: takes out of the rows
 * every chat that was deleted while the answer was written, and keeps the rest
 * from being deleted until the transaction ends (the deletion then sees the
 * saved rows and cleans them itself).
 *
 * The answer's own chat is locked here too, and all in id order, as "delete all
 * chats" locks: call it before anything else touches the chat.
 */
export const keepOnlyLiveSources = async (
  {
    userId,
    chatId,
    rows,
    chatLock,
  }: {
    userId: string;
    chatId: string;
    rows: DBMessage[];
    chatLock: "update" | "key share";
  },
  tx: DatabaseExecutor
): Promise<DBMessage[]> => {
  const sourceIds = rows.flatMap(({ parts }) => collectSourceChatIds(parts));
  const deletedIds = new Set<string>();

  for (const id of [...new Set([...sourceIds, chatId])].sort()) {
    const [found] = await tx
      .select({ id: chat.id })
      .from(chat)
      .where(and(eq(chat.id, id), eq(chat.userId, userId)))
      .for(id === chatId ? chatLock : "key share");
    if (!found && id !== chatId) {
      deletedIds.add(id);
    }
  }

  return deletedIds.size === 0
    ? rows
    : rows.map((row) => ({
        ...row,
        parts: removeChatsFromParts(row.parts, deletedIds),
      }));
};
