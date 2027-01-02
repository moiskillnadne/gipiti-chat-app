export const MAX_CHAT_SEARCHES_PER_TURN = 3;

export const MAX_CHAT_READS_PER_TURN = 3;

export const MAX_SEARCH_QUERY_CHARS = 200;

/** Words of a query that are looked for; the rest is ignored. */
export const MAX_SEARCH_TERMS = 10;

export const MAX_FOUND_CHATS = 8;

export const MAX_SNIPPETS_PER_CHAT = 2;

export const SNIPPET_CHARS = 300;

/** Characters kept before the match in a snippet. */
export const SNIPPET_LEAD_CHARS = 100;

export const CHAT_PAGE_CHARS = 8000;

export const SEARCH_STATEMENT_TIMEOUT_MS = 3000;

/** `to_tsvector` fails on a very long text; words after this are not stemmed. */
export const MAX_INDEXED_CHARS = 200_000;
