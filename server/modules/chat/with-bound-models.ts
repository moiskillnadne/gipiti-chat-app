import { resolveChatModelId } from "@/lib/chat/chat-model";
import { getLastAssistantModelIds } from "@/server/modules/chat/queries/get-last-assistant-model-ids";

/**
 * Replaces each chat's stored `modelId` with the model the chat is bound to,
 * by the rule of the web page and of the turn (`resolveChatModelId`): the
 * stored model, else that of the last assistant answer, and null when there is
 * none or it is hidden or retired (the next turn then takes the model it
 * names). The answers are read once, for the chats without a stored model.
 */
export const withBoundModels = async <
  TChat extends { id: string; modelId: string | null },
>(
  chats: TChat[]
): Promise<TChat[]> => {
  const lastModelIds = await getLastAssistantModelIds(
    chats.filter((chat) => chat.modelId === null).map((chat) => chat.id)
  );

  return chats.map((chat) => ({
    ...chat,
    modelId: resolveChatModelId({
      chatModelId: chat.modelId,
      lastAssistantModelId: lastModelIds.get(chat.id) ?? null,
    }),
  }));
};
