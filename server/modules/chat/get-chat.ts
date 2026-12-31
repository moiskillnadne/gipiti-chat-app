import {
  getChatOwnedByUser,
  type OwnedChat,
} from "@/server/modules/chat/queries/get-chat-owned-by-user";
import { withBoundModels } from "@/server/modules/chat/with-bound-models";

export type GetChatResult =
  | { status: "ok"; chat: OwnedChat }
  /** No such chat, or it is another user's: one answer for both. */
  | { status: "chat_not_found" };

export const getChat = async ({
  userId,
  chatId,
}: {
  userId: string;
  chatId: string;
}): Promise<GetChatResult> => {
  const chat = await getChatOwnedByUser({ chatId, userId });

  if (!chat) {
    return { status: "chat_not_found" };
  }
  const [bound] = await withBoundModels([chat]);

  return { status: "ok", chat: bound };
};
