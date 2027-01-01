import { isDevelopmentEnvironment } from "@/server/env";
import {
  ATTEMPT_TTL_MS,
  CODE_TTL_MS,
  TICKET_TTL_MS,
} from "@/server/modules/auth/external/attempt-policy";

/**
 * The cookie that ties an attempt to the browser that started it. `__Host-`
 * keeps a subdomain from planting one; it needs `Secure`.
 */
export const BROWSER_COOKIE_NAME = isDevelopmentEnvironment
  ? "gipiti_signin"
  : "__Host-gipiti_signin";

export const BROWSER_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  maxAge: ATTEMPT_TTL_MS / 1000,
  secure: !isDevelopmentEnvironment,
} as const;

/**
 * How long the cookie is renewed for after a letter, in seconds: as long as the
 * code lives, or what is left of the hour it was set for on the way back from
 * the service, if that is longer. So it never lives past an hour, and renewing
 * never takes away the time to ask for another letter.
 */
export const renewedCookieMaxAge = (
  stateUsedAt: Date | null,
  now = Date.now()
): number => {
  const leftOfTheHour = stateUsedAt
    ? stateUsedAt.getTime() + ATTEMPT_TTL_MS - now
    : 0;

  return Math.ceil(Math.max(CODE_TTL_MS, leftOfTheHour) / 1000);
};

/**
 * Carries the end of the code step of a mobile app's attempt to the route that
 * sends the browser to the app, so that the only address of ours that can hold
 * the one-time code is `/app/sign-in`, which for that reason has no script or
 * analytics and is `no-store` and `no-referrer`.
 */
export const APP_RETURN_COOKIE_NAME = isDevelopmentEnvironment
  ? "gipiti_signin_app"
  : "__Host-gipiti_signin_app";

export const APP_RETURN_COOKIE_OPTIONS = {
  ...BROWSER_COOKIE_OPTIONS,
  maxAge: TICKET_TTL_MS / 1000,
} as const;
