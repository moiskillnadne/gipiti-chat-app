import { and, eq, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chat, project } from "@/server/db/schema";
import type { OwnedChat } from "@/server/modules/chat/queries/get-chat-owned-by-user";
import { withBoundModels } from "@/server/modules/chat/with-bound-models";

export type MoveChatResult =
  | { status: "ok"; chat: OwnedChat; hasChangedProject: boolean }
  /** No such chat, or it is another user's. */
  | { status: "chat_not_found" }
  /** No such project, or it is another user's. */
  | { status: "project_not_found" }
  | { status: "project_archived" };

export type MoveChatArgs = {
  userId: string;
  chatId: string;
  projectId?: string | null;
  title?: string;
};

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
  modelId: chat.modelId,
};

/**
 * Changes a chat of the user: its title, and the project it is in (`null`
 * takes it out). What is left `undefined` stays as it is; both changes are
 * made together or not at all.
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
const changeChat = async ({
  userId,
  chatId,
  projectId,
  title,
}: MoveChatArgs): Promise<MoveChatResult> => {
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
    const hasChangedProject =
      projectId !== undefined && current.projectId !== targetId;
    if (hasChangedProject && target?.archivedAt) {
      return { status: "project_archived" };
    }
    if (!hasChangedProject && title === undefined) {
      return { status: "ok", chat: current, hasChangedProject };
    }

    const [changed] = await tx
      .update(chat)
      .set({
        ...(title === undefined ? {} : { title }),
        ...(hasChangedProject
          ? {
              projectId: targetId,
              lastMessageAt: targetId ? LAST_ACTIVITY : null,
            }
          : {}),
      })
      .where(isOwnChat)
      .returning(chatColumns);

    return { status: "ok", chat: changed, hasChangedProject };
  });
};

export const moveChat = async (args: MoveChatArgs): Promise<MoveChatResult> => {
  const result = await changeChat(args);
  if (result.status !== "ok") {
    return result;
  }
  // Read after the commit, so no lock is held for it.
  const [bound] = await withBoundModels([result.chat]);

  return { ...result, chat: bound };
};
