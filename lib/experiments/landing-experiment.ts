/** The A/B test of the home page: the names the proxy and the pages share. */
export const LANDING_EXPERIMENT_NAME = "landing_v2";

export type LandingVariant = "old" | "new";

/**
 * Why the split did not choose a page: the flag was asked and failed, or was
 * not asked at all (a crawler, an automated browser, a request with no id).
 */
export const LANDING_FALLBACK_REASONS = ["flag_failed", "not_asked"] as const;

export type LandingFallbackReason = (typeof LANDING_FALLBACK_REASONS)[number];

/** `failed`: the flag was asked and gave no answer. */
export type LandingFlagOutcome = LandingVariant | "failed";

export const LANDING_PATH = "/";
/** Where the new page lives; visitors only see it rewritten under `/`. */
export const LANDING_V2_PATH = "/landing-v2";

/** `/?landing=new|old|auto` starts and ends a preview. */
export const LANDING_QUERY_PARAMETER = "landing";

/** The previewed variant. httpOnly: only the proxy reads it. */
export const LANDING_PREVIEW_COOKIE_NAME = "gipiti_landing";

/**
 * Set and cleared with the preview cookie, but readable by script: the pages
 * are static, so this is how an exposure learns that it was forced.
 */
export const LANDING_FORCED_COOKIE_NAME = "gipiti_landing_forced";

/**
 * Set, with the reason as its value, when the old page is served without the
 * split having chosen it; cleared by the next answer the flag gives. Readable
 * by script, like the one above.
 */
export const LANDING_FALLBACK_COOKIE_NAME = "gipiti_landing_fallback";

// As long as the client router keeps a static page it fetched: a shorter life
// could leave a cached fallback page unmarked.
export const LANDING_FALLBACK_MAX_AGE_SECONDS = 5 * 60;

export const LANDING_PREVIEW_MAX_AGE_SECONDS = 24 * 60 * 60;

export const parseLandingVariant = (
  value: string | null | undefined
): LandingVariant | null => (value === "new" || value === "old" ? value : null);

const hasCookie = (cookieString: string, name: string): boolean =>
  cookieString.split(";").some((part) => part.trim().startsWith(`${name}=`));

/** Whether `document.cookie` says the page was shown by a preview. */
export const isForcedExposure = (cookieString: string): boolean =>
  hasCookie(cookieString, LANDING_FORCED_COOKIE_NAME);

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
  variant: LandingVariant
): LandingFallbackReason | null => {
  if (variant !== "old" || isForcedExposure(cookieString)) {
    return null;
  }
  const value = readCookie(cookieString, LANDING_FALLBACK_COOKIE_NAME);

  return LANDING_FALLBACK_REASONS.find((reason) => reason === value) ?? null;
};
