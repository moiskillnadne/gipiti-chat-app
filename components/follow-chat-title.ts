import {
  type ChatHistoryPages,
  findChat,
} from "@/components/chat-history-cache";
import { getPlaceholderTitle } from "@/lib/chat/placeholder-title";
import type { ChatMessage } from "@/lib/types";

/** Waits before each new look at the list: about 15 s in all. */
export const TITLE_CHECK_DELAYS_MS = [1000, 2000, 4000, 8000] as const;

const HALF_EMOJI_AT_END = /[\uD800-\uDBFF]$/;

/**
 * The placeholder title of a chat that has had only its first turn, or null: a
 * later turn finds the generated title in place, or never gets one.
 */
export const getFirstTurnPlaceholder = (
  messages: readonly ChatMessage[]
): string | null => {
  const userMessages = messages.filter((message) => message.role === "user");
  return userMessages.length === 1
    ? getPlaceholderTitle(userMessages[0].parts)
    : null;
};

/**
 * The placeholder as it comes back from the database: the cut can leave half an
 * emoji at the end, which UTF-8 stores as the replacement character.
 */
const toStoredTitle = (title: string): string =>
  title.replace(HALF_EMOJI_AT_END, "\uFFFD");

type FollowChatTitleParams = {
  chatId: string;
  placeholderTitle: string;
  /** The pages just read at the end of the turn. */
  initialPages: ChatHistoryPages;
  /** Reads the history again and answers with what is cached then. */
  refreshPages: () => Promise<ChatHistoryPages>;
};

const wait = (delayMs: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });

/**
 * The server writes the title of a new chat after the answer has ended, so the
 * refresh at the end of the turn still reads the placeholder. This reads the
 * history a few more times, until the title is there. It outlives the chat's
 * page on purpose: the sidebar stays when the user goes to another chat.
 */
export const followChatTitle = async ({
  chatId,
  placeholderTitle,
  initialPages,
  refreshPages,
}: FollowChatTitleParams): Promise<void> => {
  const storedPlaceholder = toStoredTitle(placeholderTitle);
  const hasGeneratedTitle = (readPages: ChatHistoryPages): boolean => {
    const chat = findChat(readPages, chatId);
    return chat !== undefined && chat.title !== storedPlaceholder;
  };

  let pages = initialPages;
  for (const delayMs of TITLE_CHECK_DELAYS_MS) {
    if (hasGeneratedTitle(pages)) {
      return;
    }
    await wait(delayMs);
    pages = await refreshPages();
  }
};
