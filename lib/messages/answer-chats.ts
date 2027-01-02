import type { ChatMessage } from "@/lib/types";
import { readText, toRecord } from "./answer-steps/read-value";
import { type ChatSearchScope, readChatScope } from "./past-chat-output";

export type AnswerChat = {
  chatId: string;
  /** Null for a deleted chat. */
  title: string | null;
  lastMessageAt: string | null;
  isDeleted: boolean;
};

export type AnswerChats = {
  /** Each chat once, in the order it was first read. */
  chats: AnswerChat[];
  scope: ChatSearchScope;
};

/** The past chats an answer read; a search alone names none. */
export const getAnswerChats = (parts: ChatMessage["parts"]): AnswerChats => {
  const chats = new Map<string, AnswerChat>();
  let scope: ChatSearchScope = "account";

  for (const part of parts) {
    if (part.type !== "tool-readChat" || part.state !== "output-available") {
      continue;
    }
    const output = toRecord(part.output);
    const chatId = readText(output.chatId);
    if (!chatId || output.error) {
      continue;
    }
    const isDeleted = output.isDeleted === true;
    // A later read of the same chat holds the newer data.
    chats.set(chatId, {
      chatId,
      title: isDeleted ? null : readText(output.title),
      lastMessageAt: readText(output.lastMessageAt),
      isDeleted,
    });
    if (readChatScope(output.scope) === "project") {
      scope = "project";
    }
  }

  return { chats: [...chats.values()], scope };
};

type AnswerChatsPlace = {
  isAssistant: boolean;
  isLoading: boolean;
  /** A turn is being recovered. */
  isBusy: boolean;
  isNewestMessage: boolean;
  /** The app gave up on this answer: an error row with a retry is under it. */
  isAnswerLost: boolean;
};

/**
 * Only under a finished answer, also a stopped one. While a lost turn is
 * recovered, and once the app gave up on it, its message does not load, yet is
 * half written.
 */
export const canShowAnswerChats = ({
  isAssistant,
  isLoading,
  isBusy,
  isNewestMessage,
  isAnswerLost,
}: AnswerChatsPlace): boolean =>
  isAssistant && !isLoading && !isAnswerLost && !(isBusy && isNewestMessage);
