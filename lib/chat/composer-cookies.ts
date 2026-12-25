import { readBrowserCookie } from "@/lib/chat/model-cookies";
import { isValidUUID } from "@/lib/utils";

/*
 * The composer's search and project choices, written by the browser: a cookie
 * set in a server action re-renders the route, which on `/chat` remounts the
 * composer and drops what was typed. The `(chat)` layout reads both.
 */

export const WEB_SEARCH_COOKIE = "web-search-enabled";
export const PROJECT_COOKIE = "chat-project";

/** Kept across browser restarts: the search choice decides what the user pays for. */
const COMPOSER_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

const writeCookie = (
  name: string,
  value: string,
  maxAgeSeconds: number
): void => {
  if (typeof document === "undefined") {
    return;
  }
  // The write must be synchronous (set before the next navigation); the Cookie Store API is async.
  // biome-ignore lint/suspicious/noDocumentCookie: synchronous write is required
  document.cookie = `${name}=${value}; path=/; max-age=${maxAgeSeconds}; samesite=lax`;
};

export const writeWebSearchCookie = (isEnabled: boolean): void => {
  writeCookie(
    WEB_SEARCH_COOKIE,
    isEnabled ? "1" : "0",
    COMPOSER_COOKIE_MAX_AGE_SECONDS
  );
};

/** Null, or anything that is not a project id, removes the cookie. */
export const writeProjectCookie = (projectId: string | null): void => {
  if (projectId && isValidUUID(projectId)) {
    writeCookie(PROJECT_COOKIE, projectId, COMPOSER_COOKIE_MAX_AGE_SECONDS);
    return;
  }
  writeCookie(PROJECT_COOKIE, "", 0);
};

/** The same rule as the layout: search is on until the user turns it off. */
export const readWebSearchCookie = (): boolean => {
  const value = readBrowserCookie(WEB_SEARCH_COOKIE);
  return value === undefined ? true : value === "1";
};

export const readProjectCookie = (): string | null =>
  readBrowserCookie(PROJECT_COOKIE) ?? null;
