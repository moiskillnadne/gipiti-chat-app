import { and, eq, isNull, ne, type SQL } from "drizzle-orm";

import { chat } from "@/server/db/schema";
import type { ChatSearchTarget } from "@/server/modules/chat-search/types";

/**
 * The chats a search or a read may touch: the user's own, behind the same
 * project wall as the current chat, never the current chat itself.
 */
export const isReadableChat = ({
  userId,
  projectId,
  currentChatId,
}: ChatSearchTarget): SQL | undefined =>
  and(
    eq(chat.userId, userId),
    projectId ? eq(chat.projectId, projectId) : isNull(chat.projectId),
    ne(chat.id, currentChatId)
  );
