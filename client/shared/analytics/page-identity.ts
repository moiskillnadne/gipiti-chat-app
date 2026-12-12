const NEW_CHAT_PATH = "/chat";
const CHAT_WITH_ID_PATTERN = /^\/chat\/[^/]+$/;

/**
 * A new chat replaces `/chat` with `/chat/<id>` on its first message
 * (`history.replaceState`): same page, it just got its id. Every other change
 * of path, `/chat/<a>` to `/chat/<b>` included, is a navigation.
 */
export const isSamePage = (previousPath: string, path: string): boolean =>
  previousPath === NEW_CHAT_PATH && CHAT_WITH_ID_PATTERN.test(path);
