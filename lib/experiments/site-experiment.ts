/** The A/B test of the public site: the names the proxy and the pages share. */
export const SITE_EXPERIMENT_NAME = "site_v2";

export type SiteVariant = "old" | "new";

/**
 * Why the split did not choose a page: the flag was asked and failed, or was
 * not asked at all (a crawler, an automated browser, a request with no id).
 */
export const SITE_FALLBACK_REASONS = ["flag_failed", "not_asked"] as const;

export type SiteFallbackReason = (typeof SITE_FALLBACK_REASONS)[number];

/** `failed`: the flag was asked and gave no answer. */
export type SiteFlagOutcome = SiteVariant | "failed";

/** `?landing=new|old|auto` on any page of the test starts and ends a preview. */
export const SITE_QUERY_PARAMETER = "landing";

/** The previewed variant. httpOnly: only the proxy reads it. */
export const SITE_PREVIEW_COOKIE_NAME = "gipiti_landing";

/**
 * Set and cleared with the preview cookie, but readable by script: the pages
 * are static, so this is how an exposure learns that it was forced.
 */
export const SITE_FORCED_COOKIE_NAME = "gipiti_landing_forced";

/**
 * Set, with the reason as its value, when the old page is served without the
 * split having chosen it; cleared by the next answer the flag gives. Readable
 * by script, like the one above.
 */
export const SITE_FALLBACK_COOKIE_NAME = "gipiti_landing_fallback";

// As long as the client router keeps a static page it fetched: a shorter life
// could leave a cached fallback page unmarked.
export const SITE_FALLBACK_MAX_AGE_SECONDS = 5 * 60;

export const SITE_PREVIEW_MAX_AGE_SECONDS = 24 * 60 * 60;

/**
 * The last variant the flag really answered for this browser, served when a
 * read fails. httpOnly.
 */
export const SITE_SPLIT_COOKIE_NAME = "gipiti_site_split";

// A day: long enough that a returning visitor keeps their site through an
// outage, short enough that an outage after the test ends cannot bring the new
// site back for longer.
export const SITE_SPLIT_MAX_AGE_SECONDS = 24 * 60 * 60;

/** The version of the page whose form is being posted; written on submit. */
export const SITE_POSTED_COOKIE_NAME = "gipiti_form_version";

// Only has to live until the post that follows.
const SITE_POSTED_MAX_AGE_SECONDS = 60;

export const buildPostedCookie = (variant: SiteVariant): string =>
  `${SITE_POSTED_COOKIE_NAME}=${variant}; Path=/; Max-Age=${SITE_POSTED_MAX_AGE_SECONDS}; SameSite=Lax`;

export const parseSiteVariant = (
  value: string | null | undefined
): SiteVariant | null => (value === "new" || value === "old" ? value : null);

const hasCookie = (cookieString: string, name: string): boolean =>
  cookieString.split(";").some((part) => part.trim().startsWith(`${name}=`));

/** Whether `document.cookie` says the page was shown by a preview. */
export const isForcedExposure = (cookieString: string): boolean =>
  hasCookie(cookieString, SITE_FORCED_COOKIE_NAME);

const readCookie = (cookieString: string, name: string): string | null => {
  const prefix = `${name}=`;
  const part = cookieString
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix));

  return part ? part.slice(prefix.length) : null;
};

/**
 * Why `document.cookie` says the old page was not the split's choice, or null.
 * The new page is only ever chosen, and a preview is its own choice.
 */
export const readFallbackReason = (
  cookieString: string,
  variant: SiteVariant
): SiteFallbackReason | null => {
  if (variant !== "old" || isForcedExposure(cookieString)) {
    return null;
  }
  const value = readCookie(cookieString, SITE_FALLBACK_COOKIE_NAME);

  return SITE_FALLBACK_REASONS.find((reason) => reason === value) ?? null;
};
