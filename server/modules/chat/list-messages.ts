import { getChatOwnedByUser } from "@/server/modules/chat/queries/get-chat-owned-by-user";
import {
  buildMessagePageQuery,
  type MessagePageArgs,
  type MessagePageRow,
} from "@/server/modules/chat/queries/list-messages-page";

export type ListMessagesResult =
  | {
      status: "ok";
      messages: MessagePageRow[];
      /** A next page exists; it starts after the last of `messages`. */
      hasMore: boolean;
    }
  /** No such chat, or it is another user's: one answer for both. */
  | { status: "chat_not_found" };

/** One page of the messages of the user's chat, newest first. */
export const listMessages = async ({
  userId,
  ...page
}: MessagePageArgs & { userId: string }): Promise<ListMessagesResult> => {
  const chat = await getChatOwnedByUser({ chatId: page.chatId, userId });
  if (!chat) {
    return { status: "chat_not_found" };
  }

  const rows = await buildMessagePageQuery(page);

  return {
    status: "ok",
    messages: rows.slice(0, page.limit),
    hasMore: rows.length > page.limit,
  };
};
