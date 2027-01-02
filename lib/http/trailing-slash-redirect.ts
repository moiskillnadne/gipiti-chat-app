/**
 * Next's own redirect of a trailing slash, with one address left out.
 *
 * Next answers `308` to every address that ends in a slash, and Sentry's
 * senders, which post the app's error reports to
 * `/api/v1/app-errors/api/<project>/envelope/`, do not follow a redirect of a
 * POST. The built-in redirect takes no exceptions, so `next.config.ts` turns it
 * off (`skipTrailingSlashRedirect`) and lists this one first in `redirects()`:
 * the same routing layer, before the other redirects, the rewrites and
 * `proxy.ts`, for every path (pages, API, files, `/.well-known`), status 308,
 * query kept. One difference: Next keeps a redirect of the config away from
 * `/_next/`, where nothing is asked for with a slash.
 *
 * No segment may be empty, and the first holds no backslash: the destination
 * is the matched path, and `//evil.com` or `/\evil.com` as a `Location` leaves
 * the site.
 */
export const TRAILING_SLASH_REDIRECT = {
  source:
    "/:path((?!api/v1/app-errors/api/[^/]+/envelope/$)[^/\\\\]+(?:/[^/]+)*)/",
  destination: "/:path",
  permanent: true,
};
