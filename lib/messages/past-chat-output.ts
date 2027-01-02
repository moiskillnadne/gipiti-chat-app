/** Guarded reads of the stored outputs of `searchChats` and `readChat`. */
import type { ChatSearchScope } from "@/server/modules/chat-search/types";
import { readList, readText, toRecord } from "./answer-steps/read-value";

export type { ChatSearchScope } from "@/server/modules/chat-search/types";

export type PastChat = {
  id: string;
  /** Null for a chat without one. */
  title: string | null;
  lastMessageAt: string | null;
};

export const readChatScope = (value: unknown): ChatSearchScope | null =>
  value === "account" || value === "project" ? value : null;

/** The chats a stored search found. */
export const readFoundChats = (value: unknown): PastChat[] =>
  readList(value).flatMap((entry) => {
    const chat = toRecord(entry);
    const id = readText(chat.id);
    const title = readText(chat.title);

    return id
      ? [{ id, title, lastMessageAt: readText(chat.lastMessageAt) }]
      : [];
  });
