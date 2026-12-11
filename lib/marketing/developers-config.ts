/**
 * Launch switch for the public developers section (`/developers` and
 * `/developers/docs`): the hub and the public API docs.
 *
 * While `false`:
 *  - both pages return 404;
 *  - both URLs are absent from the sitemap;
 *  - the nav and footer have no "API" link;
 *  - `Accept: text/markdown` does not rewrite them;
 *  - a blog post of the developers category gets the ordinary chat CTA, so no
 *    link ever points to a 404.
 *
 * To launch: flip this to `true` (together with publishing the guides) and
 * redeploy. No other change is required.
 */
export const IS_DEVELOPERS_SECTION_ENABLED = false;

export const DEVELOPERS_PATH = "/developers";
export const DEVELOPERS_DOCS_PATH = "/developers/docs";
