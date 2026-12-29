import { isDevelopmentEnvironment } from "@/server/env";
import { ATTEMPT_TTL_MS } from "@/server/modules/auth/external/attempt-policy";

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
