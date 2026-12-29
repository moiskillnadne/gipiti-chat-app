import {
  parseSiteVariant,
  type SiteFallbackReason,
  type SiteFlagOutcome,
  type SiteVariant,
} from "./site-experiment";
import {
  findSitePage,
  isReadySitePage,
  isSiteV2Path,
  toPublicPath,
} from "./site-pages";

export type SiteRequest = {
  path: string;
  /** The `landing` query value, or null. */
  landingQuery: string | null;
  /** The `gipiti_landing` cookie. */
  previewCookie: string | undefined;
  /** Read for `/` only: elsewhere a session changes nothing. */
  hasSession: boolean;
  /** A browser loading the page, not a client-side fetch of it. */
  isPageLoad: boolean;
  /** For a posted form, the version of the page that posted it. */
  postedFrom: string | undefined;
  /** The `gipiti_site_split` cookie: what the flag last answered. */
  rememberedVariant: string | undefined;
};

export type SiteDecision = {
  /** The version to serve; null when the split has nothing to say here. */
  variant: SiteVariant | null;
  /** Chosen by a preview, not by the split. */
  isForced: boolean;
  /** What to do with the preview cookie (and its script-readable twin). */
  cookie: { action: "set"; value: SiteVariant } | { action: "clear" } | null;
  /** The path to go to instead. */
  redirect: string | null;
  /**
   * What to do with the fallback mark: set it with the reason when the split
   * did not choose the old page, clear it when the flag answered.
   */
  fallbackMark: SiteFallbackReason | "clear" | null;
  /** A real answer of the flag, to be remembered. */
  answer: SiteVariant | null;
};

const NOTHING: SiteDecision = {
  variant: null,
  isForced: false,
  cookie: null,
  redirect: null,
  fallbackMark: null,
  answer: null,
};

/** The preview command of the query, or null when it holds none. */
const toPreviewCommand = (
  landingQuery: string | null
): SiteDecision["cookie"] => {
  if (landingQuery === "auto") {
    return { action: "clear" };
  }
  const value = parseSiteVariant(landingQuery);

  return value ? { action: "set", value } : null;
};

/**
 * The version a posted form came from. The answer to a server action carries
 * the page rendered anew, so another version would replace the form under the
 * visitor, and what it was waiting for (signing them in) would be lost.
 */
const toPostedVersion = ({ path, postedFrom }: SiteRequest) =>
  isReadySitePage(path) ? parseSiteVariant(postedFrom) : null;

/** A signed-in visitor of `/` goes to the chat. */
const isSignedInHome = ({ path, hasSession }: SiteRequest): boolean =>
  path === "/" && hasSession;

/**
 * Whether the split decides this request, so that the flag is worth asking:
 * a signed-in visitor of `/` goes to the chat and a preview has already chosen.
 */
export const needsSiteFlag = (request: SiteRequest): boolean =>
  isReadySitePage(request.path) &&
  toPostedVersion(request) === null &&
  toPreviewCommand(request.landingQuery) === null &&
  parseSiteVariant(request.previewCookie) === null &&
  !isSignedInHome(request);

/**
 * What a request the flag could not decide gets. A failed read repeats what the
 * flag last answered this browser, so that one failure does not move a visitor
 * to the other site. Otherwise, and when the flag was not asked, the old page,
 * marked so that it is left out of the test.
 */
const toSplitDecision = (
  flagResult: SiteFlagOutcome | null,
  rememberedVariant: string | undefined
): SiteDecision => {
  if (flagResult === null) {
    return { ...NOTHING, variant: "old", fallbackMark: "not_asked" };
  }
  if (flagResult !== "failed") {
    return {
      ...NOTHING,
      variant: flagResult,
      fallbackMark: "clear",
      answer: flagResult,
    };
  }
  const remembered = parseSiteVariant(rememberedVariant);

  return remembered
    ? { ...NOTHING, variant: remembered, fallbackMark: "clear" }
    : { ...NOTHING, variant: "old", fallbackMark: "flag_failed" };
};

/**
 * Which version a request gets. `flagResult` is null when the flag was not
 * asked (a crawler, a browser with no id).
 */
export const resolveSiteVariant = ({
  flagResult,
  ...request
}: SiteRequest & {
  flagResult: SiteFlagOutcome | null;
}): SiteDecision => {
  const { path, landingQuery, previewCookie, isPageLoad } = request;

  if (isSiteV2Path(path)) {
    return { ...NOTHING, redirect: toPublicPath(path) };
  }
  if (findSitePage(path) === null) {
    return NOTHING;
  }

  const command = toPreviewCommand(landingQuery);
  if (command) {
    return { ...NOTHING, cookie: command, redirect: path };
  }

  const posted = toPostedVersion(request);
  if (posted) {
    return { ...NOTHING, variant: posted };
  }

  const previewed = parseSiteVariant(previewCookie);
  // A signed-in visitor sees their preview when they load `/`; «new chat», the
  // logo and the like navigate to `/` and must still end in the chat.
  if (
    previewed &&
    isReadySitePage(path) &&
    (isPageLoad || !isSignedInHome(request))
  ) {
    return { ...NOTHING, variant: previewed, isForced: true };
  }
  if (isSignedInHome(request)) {
    return { ...NOTHING, redirect: "/chat" };
  }
  if (!isReadySitePage(path)) {
    return NOTHING;
  }

  return toSplitDecision(flagResult, request.rememberedVariant);
};
