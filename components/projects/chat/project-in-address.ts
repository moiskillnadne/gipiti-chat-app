import { getChatIdOfPath, isPathOfChat, withProjectParam } from "./address";

/**
 * Changes only the project in the query. It passes Next's own history state
 * back, so Next does not take it for a navigation of the app: a `{}` here makes
 * Next restore the current page, which drops a navigation the user has just
 * started (this runs when an answer arrives, at any moment).
 */
export const rewriteProjectParam = (projectId: string | null): void => {
  const { pathname, search, hash } = window.location;
  const current = `${pathname}${search}${hash}`;
  const next = withProjectParam(current, projectId);
  if (next !== current) {
    window.history.replaceState(window.history.state, "", next);
  }
};

/** A pick of the user in a chat that is not stored, which Next should know of. */
export const showPickedProject = (
  chatId: string,
  projectId: string | null
): void => {
  const { pathname, search, hash } = window.location;
  if (isPathOfChat(pathname, chatId)) {
    const next = withProjectParam(`${pathname}${search}${hash}`, projectId);
    window.history.replaceState({}, "", next);
  }
};

/** Drops `?project=` from the address of this chat, and of no other page. */
export const dropProjectFromChatAddress = (chatId: string): void => {
  if (getChatIdOfPath(window.location.pathname) === chatId) {
    rewriteProjectParam(null);
  }
};
