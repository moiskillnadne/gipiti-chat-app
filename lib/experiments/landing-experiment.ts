/** The A/B test of the home page: the names the proxy and the pages share. */
export const LANDING_EXPERIMENT_NAME = "landing_v2";

export type LandingVariant = "old" | "new";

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

export const LANDING_PREVIEW_MAX_AGE_SECONDS = 24 * 60 * 60;

export const parseLandingVariant = (
  value: string | null | undefined
): LandingVariant | null => (value === "new" || value === "old" ? value : null);

/** Whether `document.cookie` says the page was shown by a preview. */
export const isForcedExposure = (cookieString: string): boolean =>
  cookieString
    .split(";")
    .some((part) => part.trim().startsWith(`${LANDING_FORCED_COOKIE_NAME}=`));
