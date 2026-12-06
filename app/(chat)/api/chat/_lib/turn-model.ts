import {
  isSelectableChatModel,
  resolveChatModelId,
} from "@/lib/chat/chat-model";

import { resolveChatMode } from "./resolve-mode";

/** What the stored chat says about its model, as the rules need it. */
export type ChatModelState = {
  modelId: string | null;
  hasMessages: boolean;
  lastAssistantModelId: string | null;
};

export type TurnModelDecision = {
  modelId: string;
  /** Set when the chat's stored model must change to `modelId`. */
  pin: { expectedModelId: string | null } | null;
};

const pinUnless = (
  chatModelId: string | null,
  modelId: string
): TurnModelDecision["pin"] =>
  chatModelId === modelId ? null : { expectedModelId: chatModelId };

/**
 * The model a turn runs on ("one chat = one model"):
 * - a new chat (`chat` is null) takes the request's model, and `saveChat`
 *   writes it;
 * - a chat without messages is not bound yet, so the request's model wins;
 * - a chat with messages keeps the model it is bound to (the pinned one, else
 *   the model of its last assistant answer), whatever the request says;
 * - a chat whose model is gone or hidden is bound again to the request's.
 */
export const decideTurnModel = ({
  requestedModelId,
  chat,
}: {
  requestedModelId: string;
  chat: ChatModelState | null;
}): TurnModelDecision => {
  if (chat === null) {
    return { modelId: requestedModelId, pin: null };
  }
  if (!chat.hasMessages) {
    return {
      modelId: requestedModelId,
      pin: pinUnless(chat.modelId, requestedModelId),
    };
  }

  const boundModelId = resolveChatModelId({
    chatModelId: chat.modelId,
    lastAssistantModelId: chat.lastAssistantModelId,
  });
  if (boundModelId !== null) {
    return {
      modelId: boundModelId,
      pin: pinUnless(chat.modelId, boundModelId),
    };
  }
  return {
    modelId: requestedModelId,
    pin: { expectedModelId: chat.modelId },
  };
};

/**
 * Whether the messages must be read to decide. Not needed when the chat is
 * pinned to a usable model that is also the request's: both ways of deciding
 * (with or without messages) end on that model and need no pin.
 */
export const needsChatModelFacts = (
  chatModelId: string | null,
  requestedModelId: string
): boolean =>
  !(
    chatModelId !== null &&
    chatModelId === requestedModelId &&
    isSelectableChatModel(chatModelId)
  );

/**
 * The model of a turn whose pin lost a race: another turn pinned the chat
 * first. Take its model when it is usable and answers in the same mode as ours
 * (the turn slot was taken for that mode); otherwise run this one turn on our
 * own model and leave the chat as the winner set it.
 */
export const adoptConcurrentPin = ({
  ownModelId,
  currentModelId,
}: {
  ownModelId: string;
  currentModelId: string | null;
}): string => {
  if (
    currentModelId !== null &&
    isSelectableChatModel(currentModelId) &&
    resolveChatMode(currentModelId) === resolveChatMode(ownModelId)
  ) {
    return currentModelId;
  }
  return ownModelId;
};
