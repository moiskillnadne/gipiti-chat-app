import { ChatSDKError } from "@/lib/errors";
import type { Chat } from "@/server/db/schema";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { requestChatStop } from "./stop-signal";

/**
 * Asks whichever instance runs turn `turnId` of `userId` to abort. Returns the
 * refusal, or null once the signal is handed over.
 */
export const stopTurn = async ({
  userId,
  chatId,
  turnId,
}: {
  userId: string;
  chatId: string;
  turnId: string;
}): Promise<ChatSDKError | null> => {
  let chat: Chat | null;
  try {
    chat = await getChatById({ id: chatId });
  } catch {
    return new ChatSDKError("not_found:chat");
  }

  // A brand-new chat may not be saved yet when an early stop arrives (the
  // first POST is still being prepared). The marker is keyed by the user and
  // by two random UUIDs and can only abort that one turn, so it is safe to accept.
  if (chat && chat.userId !== userId) {
    return new ChatSDKError("forbidden:chat");
  }

  await requestChatStop({ userId, chatId, turnId });
  return null;
};
