import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import { isForeignKeyViolationOf } from "@/server/db/foreign-key-violation";
import { chat } from "@/server/db/schema";

const PROJECT_CONSTRAINT = "Chat_project_id_Project_id_fk";

type NewChat = {
  id: string;
  userId: string;
  title: string;
  /** The model the chat is bound to from its first turn. */
  modelId: string;
  /** The project the chat is bound to; the caller has checked its owner. */
  projectId?: string;
};

const insertChat = ({ id, userId, title, modelId, projectId }: NewChat) =>
  db.insert(chat).values({
    id,
    createdAt: new Date(),
    userId,
    title,
    modelId,
    projectId,
  });

/**
 * Saves a new chat. A project deleted after the caller read it does not refuse
 * the chat: it is saved without a project.
 */
export async function saveChat(newChat: NewChat) {
  try {
    try {
      return await insertChat(newChat);
    } catch (error) {
      if (
        !(
          newChat.projectId &&
          isForeignKeyViolationOf(error, PROJECT_CONSTRAINT)
        )
      ) {
        throw error;
      }
      console.warn("Saving a chat without its deleted project", {
        chatId: newChat.id,
      });
      return await insertChat({ ...newChat, projectId: undefined });
    }
  } catch (_error) {
    throw new ChatSDKError("bad_request:database", "Failed to save chat");
  }
}
