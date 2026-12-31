import { ChatSDKError } from "@/lib/errors";
import { db } from "@/server/db/connection";
import type { DBMessage } from "@/server/db/schema";
import { isUniqueViolation } from "@/server/db/unique-violation";
import { insertChat, isDeletedProjectError, type NewChat } from "./save-chat";
import { insertNewMessage, touchProjectChats } from "./save-messages";

export type CreateChatWithMessageResult =
  | "created"
  /** Another request created the chat first. */
  | "chat_taken"
  /** The message id is already stored, in any chat. */
  | "message_taken";

/** Rolls the chat back when its first message cannot be inserted. */
class MessageTakenError extends Error {}

const insertBoth = async (
  newChat: NewChat,
  firstMessage: DBMessage
): Promise<void> => {
  await db.transaction(async (tx) => {
    await insertChat(newChat, tx);
    if (!(await insertNewMessage(firstMessage, tx))) {
      throw new MessageTakenError();
    }
  });
};

/**
 * Creates a chat together with its first message, or neither: a refused
 * message leaves no empty chat behind. A project deleted after the caller read
 * it does not refuse the chat (as in `saveChat`).
 */
export const createChatWithMessage = async (
  newChat: NewChat,
  firstMessage: DBMessage
): Promise<CreateChatWithMessageResult> => {
  try {
    try {
      await insertBoth(newChat, firstMessage);
    } catch (error) {
      if (!isDeletedProjectError(newChat, error)) {
        throw error;
      }
      console.warn("Saving a chat without its deleted project", {
        chatId: newChat.id,
      });
      await insertBoth({ ...newChat, projectId: undefined }, firstMessage);
    }
  } catch (error) {
    if (error instanceof MessageTakenError) {
      return "message_taken";
    }
    if (isUniqueViolation(error)) {
      return "chat_taken";
    }
    throw new ChatSDKError("bad_request:database", "Failed to save chat");
  }
  await touchProjectChats([firstMessage]);
  return "created";
};
