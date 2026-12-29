import {
  LANDING_PATH,
  LANDING_V2_PATH,
  type LandingFallbackReason,
  type LandingFlagOutcome,
  type LandingVariant,
  parseLandingVariant,
} from "./landing-experiment";

export type LandingRequest = {
  path: string;
  /** The `landing` query value, or null. */
  landingQuery: string | null;
  /** The `gipiti_landing` cookie. */
  previewCookie: string | undefined;
  hasSession: boolean;
  /** A browser loading the page, not a client-side fetch of it. */
  isPageLoad: boolean;
};

export type LandingDecision = {
  /** The page to serve; null when this answer serves no home page. */
  variant: LandingVariant | null;
  /** Chosen by a preview, not by the split. */
  isForced: boolean;
  /** What to do with the preview cookie (and its script-readable twin). */
  cookie: { action: "set"; value: LandingVariant } | { action: "clear" } | null;
  redirect: "/" | "/chat" | null;
  /**
   * What to do with the fallback mark: set it with the reason when the split
   * did not choose the old page, clear it when the flag answered.
   */
  fallbackMark: LandingFallbackReason | "clear" | null;
};

const NOTHING: LandingDecision = {
  variant: null,
  isForced: false,
  cookie: null,
  redirect: null,
  fallbackMark: null,
};

/** The preview command of the query, or null when it holds none. */
const toPreviewCommand = (
  landingQuery: string | null
): LandingDecision["cookie"] => {
  if (landingQuery === "auto") {
    return { action: "clear" };
  }
  const value = parseLandingVariant(landingQuery);

  return value ? { action: "set", value } : null;
};

/**
 * Whether the split decides this request, so that the flag is worth asking:
 * a signed-in visitor goes to the chat and a preview has already chosen.
 */
export const needsLandingFlag = ({
  path,
  landingQuery,
  previewCookie,
  hasSession,
}: Omit<LandingRequest, "isPageLoad">): boolean =>
  path === LANDING_PATH &&
  toPreviewCommand(landingQuery) === null &&
  parseLandingVariant(previewCookie) === null &&
  !hasSession;

/**
 * Which home page a request gets. `flagResult` is null when the flag was not
 * asked (a crawler, a browser with no id); that and a failed read both mean
 * the old page, marked so that it is left out of the test.
 */
export const resolveLandingVariant = ({
  flagResult,
  ...request
}: LandingRequest & {
  flagResult: LandingFlagOutcome | null;
}): LandingDecision => {
  const { path, landingQuery, previewCookie, hasSession, isPageLoad } = request;

  if (path === LANDING_V2_PATH) {
    return { ...NOTHING, redirect: LANDING_PATH };
  }
  if (path !== LANDING_PATH) {
    return NOTHING;
  }

  const command = toPreviewCommand(landingQuery);
  if (command) {
    return { ...NOTHING, cookie: command, redirect: LANDING_PATH };
  }

  const previewed = parseLandingVariant(previewCookie);
  // A signed-in visitor sees their preview when they load `/`; «new chat», the
  // logo and the like navigate to `/` and must still end in the chat.
  if (previewed && (isPageLoad || !hasSession)) {
    return { ...NOTHING, variant: previewed, isForced: true };
  }
  if (hasSession) {
    return { ...NOTHING, redirect: "/chat" };
  }

  if (flagResult === null) {
    return { ...NOTHING, variant: "old", fallbackMark: "not_asked" };
  }
  if (flagResult === "failed") {
    return { ...NOTHING, variant: "old", fallbackMark: "flag_failed" };
  }

  return { ...NOTHING, variant: flagResult, fallbackMark: "clear" };
};
