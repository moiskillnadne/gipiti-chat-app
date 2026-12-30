import type { SitePage } from "./site-pages";

/**
 * The pages that have a new version. Only these are switched by the split or a
 * preview, and only these report an exposure. A section adds its pages on the
 * line below its own comment, together with the route files under
 * `app/(site-v2)/site-v2/`; a test checks that each entry has one.
 */
export const READY_SITE_PAGES: readonly SitePage[] = [
  // Home
  "/",
  // Models: /models, /models/[slug]
  "/models",
  "/models/[slug]",
  // Blog: /blog, /blog/[slug]
  "/blog",
  "/blog/[slug]",
  // Developers: /developers, /developers/docs
  "/developers",
  "/developers/docs",
  // Legal: /legal/offer, /legal/privacy, /legal/requisites, /legal/support
  "/legal/offer",
  "/legal/privacy",
  "/legal/requisites",
  "/legal/support",
  // Auth: /login (and the two pages that finish a sign-in through a service),
  // /register, /forgot-password, /reset-password
  "/login",
  "/login/confirm",
  "/login/email",
  "/register",
  "/forgot-password",
  "/reset-password",
];
