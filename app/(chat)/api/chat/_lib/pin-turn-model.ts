import { ChatSDKError } from "@/lib/errors";
import { pinChatModel } from "@/server/modules/chat/queries/pin-chat-model";

import type { TurnModel } from "./resolve-turn-model";
import { adoptConcurrentPin } from "./turn-model";

/**
 * Writes the turn model into the chat when the decision asked for it, and
 * returns the model the turn runs on. A lost race (another turn pinned the
 * chat first) is settled by `adoptConcurrentPin`; when the winner's model is
 * of another mode the turn is refused with `conflict:chat`. A chat deleted
 * since it was read is refused with `not_found:chat`.
 *
 * Call it only for a chat the caller owns, after the turn slot is taken.
 */
export const pinTurnModel = async ({
  turnModel,
  chatId,
  userId,
}: {
  turnModel: TurnModel;
  chatId: string;
  userId: string;
}): Promise<string> => {
  const { modelId: ownModelId, existingChat, pin } = turnModel;
  if (!(existingChat && pin)) {
    return ownModelId;
  }

  const pinResult = await pinChatModel({
    chatId,
    modelId: ownModelId,
    expectedModelId: pin.expectedModelId,
  });
  if (pinResult.status === "pinned") {
    return ownModelId;
  }
  if (pinResult.status === "missing") {
    throw new ChatSDKError("not_found:chat");
  }

  const adoptedModelId = adoptConcurrentPin({
    ownModelId,
    currentModelId: pinResult.currentModelId,
  });
  // Ids only, never message text.
  console.warn("[chat-model-pin-lost]", {
    userId,
    chatId,
    ownModelId,
    currentModelId: pinResult.currentModelId,
    adoptedModelId,
  });
  if (adoptedModelId === null) {
    throw new ChatSDKError("conflict:chat");
  }
  return adoptedModelId;
};
