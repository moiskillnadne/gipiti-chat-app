const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Postgres throws (22P02) when a uuid column is compared with text that is
 * not a uuid; services check an id from a URL with this before any query.
 * (`lib/utils.ts#isValidUUID` is the same test, but that file pulls in
 * unrelated client and error code, so it is not imported into this module.)
 */
export const isUuid = (value: string): boolean => UUID_PATTERN.test(value);
