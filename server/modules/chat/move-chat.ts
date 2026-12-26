import { and, eq, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chat, project } from "@/server/db/schema";
import type { OwnedChat } from "@/server/modules/chat/queries/get-chat-owned-by-user";

export type MoveChatResult =
  | { status: "ok"; chat: OwnedChat; hasChangedProject: boolean }
  /** No such chat, or it is another user's. */
  | { status: "chat_not_found" }
  /** No such project, or it is another user's. */
  | { status: "project_not_found" }
  | { status: "project_archived" };

/** The newest message of the chat, else its own creation time. */
const LAST_ACTIVITY = sql`coalesce(
  (SELECT max("Message_v2"."createdAt") FROM "Message_v2" WHERE "Message_v2"."chatId" = "Chat"."id"),
  "Chat"."createdAt"
)`;

const chatColumns = {
  id: chat.id,
  title: chat.title,
  createdAt: chat.createdAt,
  projectId: chat.projectId,
  lastMessageAt: chat.lastMessageAt,
};

/**
 * Moves a chat of the user into a project of theirs, or out of its project.
 *
 * Lock order: the target project, then the chat. It is the order a project's
 * deletion takes them in (the project row, then `ON DELETE SET NULL` on its
 * chats), and nothing that holds a chat row goes on to lock a project, so this
 * adds no cycle. The source project is not locked: clearing the reference
 * needs no lock on it.
 *
 * - `FOR SHARE` on the project keeps it from being deleted or archived until
 *   the move commits; one deleted first is `project_not_found`.
 * - `FOR UPDATE` on the chat also holds back a new message (its foreign key
 *   locks the chat), so no message is missed by `last_message_at`.
 */
export const moveChat = async ({
  userId,
  chatId,
  projectId,
}: {
  userId: string;
  chatId: string;
  projectId: string | null;
}): Promise<MoveChatResult> => {
  // Postgres returns a uuid in lower case; a client may send it in upper case.
  const targetId = projectId?.toLowerCase() ?? null;

  return await db.transaction(async (tx): Promise<MoveChatResult> => {
    const [target] = targetId
      ? await tx
          .select({ archivedAt: project.archivedAt })
          .from(project)
          .where(and(eq(project.id, targetId), eq(project.userId, userId)))
          .for("share")
      : [];
    if (targetId && !target) {
      return { status: "project_not_found" };
    }

    const isOwnChat = and(eq(chat.id, chatId), eq(chat.userId, userId));
    const [current] = await tx
      .select(chatColumns)
      .from(chat)
      .where(isOwnChat)
      .for("update");
    if (!current) {
      return { status: "chat_not_found" };
    }
    if (current.projectId === targetId) {
      return { status: "ok", chat: current, hasChangedProject: false };
    }
    if (target?.archivedAt) {
      return { status: "project_archived" };
    }

    const [moved] = await tx
      .update(chat)
      .set({
        projectId: targetId,
        lastMessageAt: targetId ? LAST_ACTIVITY : null,
      })
      .where(isOwnChat)
      .returning(chatColumns);

    return { status: "ok", chat: moved, hasChangedProject: true };
  });
};
