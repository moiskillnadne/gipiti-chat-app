import type { ChatMessage } from "@/lib/types";
import type { DBMessage } from "@/server/db/schema";
import { createChatWithMessage } from "@/server/modules/chat/queries/create-chat-with-message";
import { getMessagesByIdsInChat } from "@/server/modules/chat/queries/get-messages-by-ids-in-chat";
import type { NewChat } from "@/server/modules/chat/queries/save-chat";
import {
  insertNewMessage,
  touchProjectChats,
} from "@/server/modules/chat/queries/save-messages";
import { TurnRefusal } from "./turn-refusal";

/**
 * What a turn may do with the user message of its request:
 * - `insert_or_resend` (the website): store it; a stored id is a regenerate;
 * - `insert_only` (API v1 `submit`): the insert decides, a stored id is refused;
 * - `existing_only` (API v1 `regenerate`): it must be the chat's last stored
 *   question; nothing is created.
 */
export type UserMessageRule =
  | "insert_or_resend"
  | "insert_only"
  | "existing_only";

export const userMessageRow = (
  chatId: string,
  message: Pick<ChatMessage, "id" | "parts">,
  createdAt: Date
): DBMessage => ({
  chatId,
  id: message.id,
  role: "user",
  parts: message.parts,
  attachments: [],
  createdAt,
  modelId: null,
});

/**
 * Stores a submitted message, and its chat when the turn creates one. Call it
 * before anything lasting: a refusal here must leave nothing behind.
 *
 * Throws 409 `message_already_sent` for a stored id (of this chat or any
 * other; the answer says nothing about which), and 409 `turn_already_exists`
 * when a parallel request with another message created the chat first.
 */
export const storeSubmittedMessage = async ({
  newChat,
  row,
}: {
  newChat: NewChat | null;
  row: DBMessage;
}): Promise<void> => {
  const alreadySent = (): TurnRefusal =>
    new TurnRefusal("conflict:chat", "message_already_sent");

  if (!newChat) {
    if (!(await insertNewMessage(row))) {
      throw alreadySent();
    }
    await touchProjectChats([row]);
    return;
  }

  const result = await createChatWithMessage(newChat, row);
  if (result === "created") {
    return;
  }
  if (result === "message_taken") {
    throw alreadySent();
  }
  // The other request may have carried this very message.
  const stored = await getMessagesByIdsInChat({
    chatId: row.chatId,
    ids: [row.id],
  });
  throw stored.length > 0
    ? alreadySent()
    : new TurnRefusal("conflict:chat", "turn_already_exists");
};

/**
 * Throws unless the message can be answered again: 404 `message_not_found`
 * when the chat does not hold this user message, 409 `message_not_last` when a
 * later question is stored (its answer would land after that one). The
 * messages must be in creation order.
 */
export const assertAnswerableUserMessage = (
  storedMessages: { id: string; role: string }[],
  messageId: string
): void => {
  const index = storedMessages.findIndex(
    (stored) => stored.id === messageId && stored.role === "user"
  );
  if (index === -1) {
    throw new TurnRefusal("not_found:chat", "message_not_found");
  }
  if (storedMessages.slice(index + 1).some((later) => later.role === "user")) {
    throw new TurnRefusal("conflict:chat", "message_not_last");
  }
};
