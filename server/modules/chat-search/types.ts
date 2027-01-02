/**
 * What the two tools of the search across past chats return. The outputs are
 * stored in the messages and drawn by the screens, so a change here is a
 * change of stored data.
 */

/** Which chats a chat may look into: those outside projects, or its project's. */
export type ChatSearchScope = "account" | "project";

/** Whose chats are read, and from which chat. Always computed on the server. */
export type ChatSearchTarget = {
  userId: string;
  /** The project the current chat is bound to; null outside projects. */
  projectId: string | null;
  /** Never found and never read. */
  currentChatId: string;
};

export type FoundChat = {
  id: string;
  title: string;
  /** ISO 8601, UTC. */
  lastMessageAt: string | null;
  snippets: string[];
};

export type ChatPage = {
  chatId: string;
  title: string;
  lastMessageAt: string | null;
  page: number;
  pageCount: number;
  text: string;
};

export type ChatSearchRefusalReason = "balance" | "disabled" | "limit";

export type ChatSearchFailure = {
  scope: ChatSearchScope;
  error: string;
  refusalReason?: ChatSearchRefusalReason;
  /** Only for a page that the chat does not have. */
  pageCount?: number;
};

export type SearchChatsOutput =
  | { scope: ChatSearchScope; today: string; chats: FoundChat[] }
  | ChatSearchFailure;

export type ReadChatOutput =
  | ({ scope: ChatSearchScope } & ChatPage)
  /** A stored output after its source chat was deleted. */
  | {
      scope: ChatSearchScope;
      chatId: string;
      lastMessageAt: string | null;
      isDeleted: true;
    }
  | ChatSearchFailure;

export const toChatSearchScope = (projectId: string | null): ChatSearchScope =>
  projectId ? "project" : "account";
