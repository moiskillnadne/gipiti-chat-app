/**
 * Remembers, per tab, the chats in which a turn was sent although the page was
 * loaded with no messages (a new chat). The browser's back button restores
 * such a page from the router cache with its old, empty data; the marker tells
 * the chat to ask the server again. Plain functions over `sessionStorage`
 * that never throw: a blocked storage only costs the refresh.
 */

const markerKey = (chatId: string): string => `sent-in-empty-chat-${chatId}`;

export const markChatSent = (chatId: string): void => {
  try {
    window.sessionStorage.setItem(markerKey(chatId), "1");
  } catch {
    // Storage blocked or full: the page just stays as the cache had it.
  }
};

export const hasChatSentMarker = (chatId: string): boolean => {
  try {
    return window.sessionStorage.getItem(markerKey(chatId)) !== null;
  } catch {
    return false;
  }
};

export const clearChatSentMarker = (chatId: string): void => {
  try {
    window.sessionStorage.removeItem(markerKey(chatId));
  } catch {
    // See `markChatSent`.
  }
};
