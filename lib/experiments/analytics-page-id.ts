import type { SiteVariant } from "./site-experiment";
import { findSitePage, type SitePage } from "./site-pages";

const PAGE_IDS: Record<SitePage, string> = {
  "/": "home",
  "/models": "models",
  "/models/[slug]": "model",
  "/blog": "blog",
  "/blog/[slug]": "article",
  "/developers": "developers",
  "/developers/docs": "developers_docs",
  "/legal/offer": "legal_offer",
  "/legal/privacy": "legal_privacy",
  "/legal/requisites": "legal_requisites",
  "/legal/support": "legal_support",
  "/login": "login",
  "/login/confirm": "login_confirm",
  "/login/email": "login_email",
  "/register": "register",
  "/forgot-password": "forgot_password",
  "/reset-password": "reset_password",
};

/**
 * The `page` prop of `section_viewed` and `faq_opened`: the kind of the page,
 * with `_v2` for its new version. The address is in the event's `path`.
 */
export const toAnalyticsPageId = (
  pathname: string,
  variant: SiteVariant
): string | null => {
  const page = findSitePage(pathname);
  if (page === null) {
    return null;
  }

  return variant === "new" ? `${PAGE_IDS[page]}_v2` : PAGE_IDS[page];
};

/** The id of a question that has none of its own: its place on the page. */
export const toFaqQuestionId = (position: number): string => `q${position + 1}`;
