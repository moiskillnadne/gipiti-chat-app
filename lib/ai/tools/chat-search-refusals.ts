import {
  MAX_CHAT_READS_PER_TURN,
  MAX_CHAT_SEARCHES_PER_TURN,
} from "@/server/modules/chat-search/limits";

/** The `error` texts of the two tools of the search across past chats. */
export const CHAT_SEARCH_DISABLED =
  "Nothing was searched or read: the user has switched off the search of past chats. Tell them, in the language of their request, that searching past chats is switched off and can be switched on in the «Память» section, and include this link as is: [раздел «Память»](/account/memory). Do not call this tool again in this answer.";

export const CHAT_SEARCH_LIMIT = `The search was not run: at most ${MAX_CHAT_SEARCHES_PER_TURN} searches are allowed in one answer. Answer with what you already have.`;

export const CHAT_READ_LIMIT = `The chat was not read: at most ${MAX_CHAT_READS_PER_TURN} reads are allowed in one answer. Answer with what you already have.`;

export const CHAT_SEARCH_BALANCE =
  "Nothing was searched or read: the user's balance does not cover more reading. Nothing was charged for it. Answer with what you already have and tell the user, in the language of their request, that the balance can be topped up at /account.";

export const CHAT_SEARCH_FAILED =
  "The search of past chats did not work this time. Answer without it and say that you could not look into past chats.";

export const CHAT_READ_FAILED =
  "The chat could not be read this time. Answer without it and say that you could not read it.";

/** One text for every chat that may not be read, so none tells it apart. */
export const CHAT_NOT_FOUND =
  "No such chat among the past chats that can be read from here. Use a chat id returned by searchChats.";
