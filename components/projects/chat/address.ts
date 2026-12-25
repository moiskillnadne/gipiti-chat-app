/** The query parameter of a chat that is not stored yet: its project. */
export const PROJECT_PARAM = "project";

const BASE_URL = "http://localhost";

/** `/chat/<id>`, with the project while the server does not have the chat. */
export const buildChatPath = (
  chatId: string,
  projectId: string | null
): string =>
  projectId
    ? `/chat/${chatId}?${PROJECT_PARAM}=${encodeURIComponent(projectId)}`
    : `/chat/${chatId}`;

/** The same path and query with the project set, or removed for `null`. */
export const withProjectParam = (
  pathAndQuery: string,
  projectId: string | null
): string => {
  const url = new URL(pathAndQuery, BASE_URL);
  if (projectId) {
    url.searchParams.set(PROJECT_PARAM, projectId);
  } else {
    url.searchParams.delete(PROJECT_PARAM);
  }

  return `${url.pathname}${url.search}${url.hash}`;
};

/** Whether the path is this chat's page, or the page of a new chat. */
export const isPathOfChat = (pathname: string, chatId: string): boolean =>
  pathname === "/chat" || pathname === `/chat/${chatId}`;

/** The id in `/chat/<id>`, else null. */
export const getChatIdOfPath = (pathname: string): string | null => {
  const [, section, id, rest] = pathname.split("/");

  return section === "chat" && id && rest === undefined ? id : null;
};
