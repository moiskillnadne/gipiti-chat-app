import { UTM_COOKIE_NAME } from "@/lib/utm/constants";
import { maskInviteCode } from "./mask-invite-code";
import type { AnalyticsEnvironment, AnalyticsUtm } from "./types";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

const asNullableString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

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

export const readBrowserEnvironment = (): AnalyticsEnvironment => {
  if (typeof window === "undefined") {
    return { path: null, buildId: null, viewport: null, utm: null };
  }

  return {
    path: maskInviteCode(window.location.pathname),
    buildId: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? null,
    viewport: readViewport(),
    utm: parseUtmCookie(document.cookie),
  };
};
