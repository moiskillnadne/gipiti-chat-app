import {
  LANDING_PATH,
  LANDING_V2_PATH,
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
   * What to do with the fallback mark: set it when the flag failed, clear it
   * when the flag answered, leave it when the flag was not asked.
   */
  fallbackMark: "set" | "clear" | null;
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
}: LandingRequest): boolean =>
  path === LANDING_PATH &&
  toPreviewCommand(landingQuery) === null &&
  parseLandingVariant(previewCookie) === null &&
  !hasSession;

/**
 * Which home page a request gets. `flagResult` is null when the flag was not
 * asked (a crawler, a browser with no id); that and a failed read both mean
 * the old page.
 */
export const resolveLandingVariant = ({
  flagResult,
  ...request
}: LandingRequest & {
  flagResult: LandingFlagOutcome | null;
}): LandingDecision => {
  const { path, landingQuery, previewCookie, hasSession } = request;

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
  if (previewed) {
    return { ...NOTHING, variant: previewed, isForced: true };
  }
  if (hasSession) {
    return { ...NOTHING, redirect: "/chat" };
  }

  if (flagResult === null) {
    return { ...NOTHING, variant: "old" };
  }
  if (flagResult === "failed") {
    return { ...NOTHING, variant: "old", fallbackMark: "set" };
  }

  return { ...NOTHING, variant: flagResult, fallbackMark: "clear" };
};
