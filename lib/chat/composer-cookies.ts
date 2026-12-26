import { readBrowserCookie } from "@/lib/chat/model-cookies";

/*
 * The composer's search choice, written by the browser: a cookie set in a server
 * action re-renders the route, which on `/chat` remounts the composer and drops
 * what was typed. The `(chat)` layout reads it.
 */

export const WEB_SEARCH_COOKIE = "web-search-enabled";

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

/** The same rule as the layout: search is on until the user turns it off. */
export const readWebSearchCookie = (): boolean => {
  const value = readBrowserCookie(WEB_SEARCH_COOKIE);
  return value === undefined ? true : value === "1";
};
