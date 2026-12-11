/**
 * Request limits of the public API, in one dependency-free place so the rate
 * limiter (`server/http/rate-limit.ts`) and the public pages state the same
 * numbers.
 */

/** Requests per minute for one API key. */
export const PUBLIC_API_KEY_LIMIT = 120;

/** Requests per minute for one account, across all its keys. */
export const PUBLIC_API_ACCOUNT_LIMIT = 300;

/** The most a request body may weigh: images travel inline as data URLs. */
export const MAX_REQUEST_BODY_BYTES = 4 * 1024 * 1024;

/** The same limit in whole megabytes, for texts. */
export const MAX_REQUEST_BODY_MEGABYTES =
  MAX_REQUEST_BODY_BYTES / (1024 * 1024);
