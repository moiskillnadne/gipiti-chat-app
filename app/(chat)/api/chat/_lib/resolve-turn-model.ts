import { ChatSDKError } from "@/lib/errors";
import type { Chat } from "@/server/db/schema";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { getLastAssistantModelId } from "@/server/modules/chat/queries/get-last-assistant-model-id";

import { type ChatModelState, decideTurnModel } from "./turn-model";

export type TurnModel = {
  modelId: string;
  /** The chat row read here, handed on so `prepareChatTurn` does not read it again. */
  existingChat: Chat | null;
  pin: { expectedModelId: string | null } | null;
};

/** Messages are read only for a chat with no pinned model, to derive one. */
const readChatModelState = async ({
  chat,
  chatId,
}: {
  chat: Chat;
  chatId: string;
}): Promise<ChatModelState> => ({
  modelId: chat.modelId,
  lastAssistantModelId:
    chat.modelId === null ? await getLastAssistantModelId({ chatId }) : null,
});

/**
 * Decide the model of a turn before the turn slot is taken. Read-only: the
 * pin is written by `prepareChatTurn`, after its ownership check and after the
 * slot, so a refusal never leaves a chat pinned.
 *
 * A chat of another user is ignored here (decided as if it did not exist, and
 * its messages are not read); `prepareChatTurn` refuses it with 403.
 *
 * Throws `conflict:chat` (409) when the request names a model of another mode
 * than the chat's own.
 */
export const resolveTurnModel = async ({
  chatId,
  userId,
  requestedModelId,
}: {
  chatId: string;
  userId: string;
  requestedModelId: string;
}): Promise<TurnModel> => {
  const existingChat = await getChatById({ id: chatId });
  const ownChat = existingChat?.userId === userId ? existingChat : null;

  const chatState = ownChat
    ? await readChatModelState({ chat: ownChat, chatId })
    : null;

  const decision = decideTurnModel({ requestedModelId, chat: chatState });
  // Ids only, never message text.
  if (decision.status === "mode_conflict") {
    console.warn("[chat-model-refused]", {
      userId,
      chatId,
      requestedModelId,
      chatModelId: decision.chatModelId,
    });
    throw new ChatSDKError("conflict:chat");
  }
  if (decision.modelId !== requestedModelId) {
    console.warn("[chat-model-override]", {
      userId,
      chatId,
      requestedModelId,
      chatModelId: decision.modelId,
    });
  }

  return { modelId: decision.modelId, existingChat, pin: decision.pin };
};
