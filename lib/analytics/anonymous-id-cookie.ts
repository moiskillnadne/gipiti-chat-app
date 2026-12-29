export const ANONYMOUS_ID_COOKIE_NAME = "gipiti_aid";

export const ANONYMOUS_ID_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The anonymous browser id in a cookie value, or null. Only a canonical
 * lower-case UUID is accepted: the value comes from the browser and goes to a
 * `uuid` column.
 */
export const parseAnonymousId = (value: string | undefined): string | null =>
  value !== undefined && UUID_PATTERN.test(value) ? value : null;

/** The anonymous id of a raw `Cookie` request header, or null. */
export const readAnonymousIdFromCookieHeader = (
  cookieHeader: string | null
): string | null => {
  const prefix = `${ANONYMOUS_ID_COOKIE_NAME}=`;
  const entry = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  return parseAnonymousId(entry?.slice(prefix.length));
};
