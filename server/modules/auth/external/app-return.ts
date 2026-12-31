import {
  type AppSignInError,
  buildAppReturnUrl,
  readAppAttempt,
} from "@/server/modules/auth/external/app-sign-in";
import { findAppAttemptByBrowser } from "@/server/modules/auth/external/queries/app-attempts";
import { isSecretShaped } from "@/server/modules/auth/external/secrets";
import { hashToken } from "@/server/modules/auth/reset-token";

// The way back to the mobile app for a browser whose attempt went through the
// code page, or can no longer go on.

const SEPARATOR = ".";
const APP_ERRORS: readonly string[] = [
  "cancelled",
  "unavailable",
  "expired",
  "rate_limited",
] satisfies AppSignInError[];

export type AppReturn = { code: string } | { error: AppSignInError };

/** The value of the cookie that carries the result to the route. */
export const serializeAppReturn = (result: AppReturn): string =>
  "code" in result
    ? `code${SEPARATOR}${result.code}`
    : `error${SEPARATOR}${result.error}`;

const isAppError = (value: string): value is AppSignInError =>
  APP_ERRORS.includes(value);

/**
 * The attempt of the app this browser holds, expired or not: it only says
 * where the app is, to report a failure to it.
 */
export const findAppSignInOfBrowser = async (
  browserSecret: string | undefined
): Promise<{ redirect: string; ticketHash: string | null } | null> => {
  if (!isSecretShaped(browserSecret)) {
    return null;
  }
  const attempt = await findAppAttemptByBrowser(hashToken(browserSecret));
  const app = attempt && readAppAttempt(attempt);

  return app
    ? { redirect: app.redirect, ticketHash: attempt.ticketHash }
    : null;
};

/**
 * The app's address for the result in the cookie, only when this browser's
 * attempt is the app's and, for a code, the code is that attempt's own.
 */
export const resolveAppReturn = async ({
  browserSecret,
  value,
}: {
  browserSecret: string | undefined;
  value: string | undefined;
}): Promise<string | null> => {
  const [kind, payload = ""] = value?.split(SEPARATOR) ?? [];
  const found = value ? await findAppSignInOfBrowser(browserSecret) : null;
  if (!found) {
    return null;
  }
  if (kind === "error" && isAppError(payload)) {
    return buildAppReturnUrl(found.redirect, { error: payload });
  }

  return kind === "code" &&
    isSecretShaped(payload) &&
    hashToken(payload) === found.ticketHash
    ? buildAppReturnUrl(found.redirect, { code: payload })
    : null;
};
