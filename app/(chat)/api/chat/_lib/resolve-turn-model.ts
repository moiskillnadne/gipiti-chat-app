import type { Chat } from "@/server/db/schema";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { getChatModelFacts } from "@/server/modules/chat/queries/get-chat-model-facts";

import {
  type ChatModelState,
  decideTurnModel,
  needsChatModelFacts,
  type TurnModelDecision,
} from "./turn-model";

export type TurnModel = {
  modelId: string;
  /** The chat row read here, handed on so `prepareChatTurn` does not read it again. */
  existingChat: Chat | null;
  pin: TurnModelDecision["pin"];
  /** The request named a model other than the one the turn runs on. */
  isRequestOverridden: boolean;
};

/** Facts for a chat whose messages need not be read (see `needsChatModelFacts`). */
const SKIPPED_FACTS = { hasMessages: true, lastAssistantModelId: null };

const readChatModelState = async ({
  chat,
  chatId,
  requestedModelId,
}: {
  chat: Chat;
  chatId: string;
  requestedModelId: string;
}): Promise<ChatModelState> => {
  // A mocked or legacy row may lack the column.
  const modelId = chat.modelId ?? null;
  const facts = needsChatModelFacts(modelId, requestedModelId)
    ? await getChatModelFacts({ chatId })
    : SKIPPED_FACTS;
  return { modelId, ...facts };
};

/**
 * Decide the model of a turn before the turn slot is taken. Read-only: the
 * pin is written by `prepareChatTurn`, after its ownership check and after the
 * slot, so a refusal never leaves a chat pinned.
 *
 * A chat of another user is ignored here (decided as if it did not exist, and
 * its messages are not read); `prepareChatTurn` refuses it with 403.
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
    ? await readChatModelState({ chat: ownChat, chatId, requestedModelId })
    : null;

  const decision = decideTurnModel({ requestedModelId, chat: chatState });
  const isRequestOverridden = decision.modelId !== requestedModelId;
  if (isRequestOverridden) {
    // Ids only, never message text.
    console.warn("[chat-model-override]", {
      userId,
      chatId,
      requestedModelId,
      chatModelId: decision.modelId,
    });
  }

  return { ...decision, existingChat, isRequestOverridden };
};
