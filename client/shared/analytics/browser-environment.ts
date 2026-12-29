import { maskInviteCode } from "@/core/analytics/mask-invite-code";
import { UTM_COOKIE_NAME } from "@/lib/utm/constants";
import { createSessionReader } from "./session";
import type {
  AnalyticsEnvironment,
  AnalyticsUtm,
  ReadEnvironmentOptions,
} from "./types";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

// UTM values are free text from the query string: one that looks like an email
// address is dropped.
const asNullableString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && !value.includes("@")
    ? value
    : null;

/**
 * First-touch UTM from the `utm_params` cookie that `UtmCapture` writes:
 * `encodeURIComponent(JSON.stringify({ utm_source, ... }))`. Returns null for
 * a missing, malformed or empty cookie; never throws.
 */
export const parseUtmCookie = (cookieString: string): AnalyticsUtm | null => {
  try {
    const entry = cookieString
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${UTM_COOKIE_NAME}=`));
    if (!entry) {
      return null;
    }
    const parsed: unknown = JSON.parse(
      decodeURIComponent(entry.slice(UTM_COOKIE_NAME.length + 1))
    );
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const utm = {
      source: asNullableString(record.utm_source),
      medium: asNullableString(record.utm_medium),
      campaign: asNullableString(record.utm_campaign),
    };

    return utm.source || utm.medium || utm.campaign ? utm : null;
  } catch {
    return null;
  }
};

const readViewport = (): AnalyticsEnvironment["viewport"] => {
  if (typeof window.matchMedia !== "function") {
    return null;
  }

  return window.matchMedia(MOBILE_MEDIA_QUERY).matches ? "mobile" : "desktop";
};

const readSession = createSessionReader({
  getStorage: () => window.sessionStorage,
  now: () => Date.now(),
  createId: () => crypto.randomUUID(),
  readReferrer: () => document.referrer,
  readHost: () => window.location.host,
  readNavigationType: () => {
    const [entry] = performance.getEntriesByType("navigation");

    return entry && "type" in entry ? String(entry.type) : null;
  },
});

export const readBrowserEnvironment = ({
  isLookBack = false,
}: ReadEnvironmentOptions = {}): AnalyticsEnvironment => {
  if (typeof window === "undefined") {
    return {
      path: null,
      buildId: null,
      viewport: null,
      utm: null,
      sessionId: null,
      entryPath: null,
      referrerHost: null,
    };
  }

  const path = maskInviteCode(window.location.pathname);

  return {
    ...readSession(path, { isLookBack }),
    path,
    buildId: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? null,
    viewport: readViewport(),
    utm: parseUtmCookie(document.cookie),
  };
};
