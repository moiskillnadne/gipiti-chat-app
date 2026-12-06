import {
  isSelectableChatModel,
  resolveChatModelId,
} from "@/lib/chat/chat-model";

import { resolveChatMode } from "./resolve-mode";

/** What the stored chat says about its model, as the rules need it. */
export type ChatModelState = {
  modelId: string | null;
  /** Only read when `modelId` is null; null otherwise. */
  lastAssistantModelId: string | null;
};

export type TurnModelDecision =
  | {
      status: "run";
      modelId: string;
      /** Set when the chat's stored model must change to `modelId`. */
      pin: { expectedModelId: string | null } | null;
    }
  | {
      /** The request names a model of another mode than the chat's own. */
      status: "mode_conflict";
      chatModelId: string;
    };

/**
 * The model a turn runs on ("one chat = one model"):
 * - a new chat (`chat` is null) takes the request's model, and `saveChat`
 *   writes it;
 * - a chat is bound when it has a usable model: the pinned one, else the
 *   model of its last assistant answer. A bound chat keeps its model whatever
 *   the request says, as long as the request is of the same mode; a request of
 *   another mode (text against an image chat) is a conflict, because running
 *   it would generate, and bill, media nobody asked for;
 * - a chat whose pinned model is gone or hidden, or that has nothing to derive
 *   a model from, is bound again to the request's model.
 */
export const decideTurnModel = ({
  requestedModelId,
  chat,
}: {
  requestedModelId: string;
  chat: ChatModelState | null;
}): TurnModelDecision => {
  if (chat === null) {
    return { status: "run", modelId: requestedModelId, pin: null };
  }

  const boundModelId = resolveChatModelId({
    chatModelId: chat.modelId,
    lastAssistantModelId: chat.lastAssistantModelId,
  });
  if (boundModelId === null) {
    return {
      status: "run",
      modelId: requestedModelId,
      pin: { expectedModelId: chat.modelId },
    };
  }
  if (resolveChatMode(boundModelId) !== resolveChatMode(requestedModelId)) {
    return { status: "mode_conflict", chatModelId: boundModelId };
  }
  return {
    status: "run",
    modelId: boundModelId,
    // Only a chat from before the binding is written; a pinned one is as is.
    pin: chat.modelId === null ? { expectedModelId: null } : null,
  };
};

/**
 * The model of a turn whose pin lost a race: another turn pinned the chat
 * first. Its model is taken when it is usable and answers in the same mode as
 * ours (the turn slot was taken for that mode). Otherwise null: the chat now
 * belongs to a model this turn cannot run on, and it is refused.
 */
export const adoptConcurrentPin = ({
  ownModelId,
  currentModelId,
}: {
  ownModelId: string;
  currentModelId: string | null;
}): string | null => {
  if (
    currentModelId !== null &&
    isSelectableChatModel(currentModelId) &&
    resolveChatMode(currentModelId) === resolveChatMode(ownModelId)
  ) {
    return currentModelId;
  }
  return null;
};
