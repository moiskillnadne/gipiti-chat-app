import { READY_SITE_PAGES } from "./ready-site-pages";

/**
 * The public pages of the test, as the addresses visitors see. Everything else
 * (`/blog/preview`, `/manage-subscription`, `/i/<code>`, the app) has one
 * version only.
 */
export const SITE_PAGES = [
  "/",
  "/models",
  "/models/[slug]",
  "/blog",
  "/blog/[slug]",
  "/developers",
  "/developers/docs",
  "/legal/offer",
  "/legal/privacy",
  "/legal/requisites",
  "/legal/support",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
] as const;

export type SitePage = (typeof SITE_PAGES)[number];

/**
 * Where the new pages live, mirroring the public addresses. Visitors only see
 * them rewritten under those.
 */
export const SITE_V2_PREFIX = "/site-v2";

/** Addresses under a `[slug]` pattern that are pages of their own. */
const NOT_SLUG_PAGES: readonly string[] = ["/blog/preview"];

const toPathPattern = (page: SitePage): RegExp =>
  new RegExp(`^${page.replace("[slug]", "[^/]+")}$`);

const PATTERNS = SITE_PAGES.map((page) => ({
  page,
  pattern: toPathPattern(page),
}));

/** The page of the test a public address belongs to, or null. */
export const findSitePage = (pathname: string): SitePage | null =>
  NOT_SLUG_PAGES.includes(pathname)
    ? null
    : (PATTERNS.find(({ pattern }) => pattern.test(pathname))?.page ?? null);

/**
 * The pages that post a form (a server action) to their own address, each with
 * the name of the cookie that remembers which version of it was served.
 */
const SHOWN_COOKIE_NAMES: Partial<Record<SitePage, string>> = {
  "/login": "gipiti_shown_login",
  "/register": "gipiti_shown_register",
  "/forgot-password": "gipiti_shown_forgot",
  "/reset-password": "gipiti_shown_reset",
};

/** That cookie's name for a path, or null for a page without forms. */
export const findShownCookieName = (pathname: string): string | null => {
  const page = findSitePage(pathname);

  return (page && SHOWN_COOKIE_NAMES[page]) ?? null;
};

/** Whether the address has a new version to switch to. */
export const isReadySitePage = (pathname: string): boolean => {
  const page = findSitePage(pathname);

  return page !== null && READY_SITE_PAGES.includes(page);
};

export const isSiteV2Path = (pathname: string): boolean =>
  pathname === SITE_V2_PREFIX || pathname.startsWith(`${SITE_V2_PREFIX}/`);

/** The internal address of a public one. */
export const toSiteV2Path = (pathname: string): string =>
  pathname === "/" ? SITE_V2_PREFIX : `${SITE_V2_PREFIX}${pathname}`;

/** The public address of a path, which may be an internal one. */
export const toPublicPath = (pathname: string): string =>
  isSiteV2Path(pathname)
    ? pathname.slice(SITE_V2_PREFIX.length) || "/"
    : pathname;
