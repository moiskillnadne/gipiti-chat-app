import {
  type AppSignInError,
  isAppSignInError,
  readAppAttempt,
} from "@/server/modules/auth/external/app-sign-in";
import { isSecretShaped } from "@/server/modules/auth/external/secrets";
import type { SubmitSignInCodeResult } from "@/server/modules/auth/external/submit-sign-in-code";
import { hashToken } from "@/server/modules/auth/reset-token";

// The way back to the mobile app for a browser whose attempt went through the
// code page, or can no longer go on.

const SEPARATOR = ".";

export type AppReturn = { code: string } | { error: AppSignInError };

/** A result and the address the app of the attempt named. */
export type AppReturnTarget = { redirect: string; result: AppReturn };

/** The value of the cookie that carries the result to the route. */
export const serializeAppReturn = (result: AppReturn): string =>
  "code" in result
    ? `code${SEPARATOR}${result.code}`
    : `error${SEPARATOR}${result.error}`;

/** The refusals after which the code page cannot go on. */
const APP_ERRORS_OF_REFUSALS: Partial<
  Record<SubmitSignInCodeResult["status"], AppSignInError>
> = {
  signup_closed: "unavailable",
  disposable_email: "unavailable",
  rate_limited: "rate_limited",
  expired: "expired",
};

/** What the app is told when the code step is over; null while it goes on. */
export const toCodeStepAppReturn = (
  result: SubmitSignInCodeResult
): AppReturn | null => {
  if (result.status === "signed_in") {
    return { code: result.ticket };
  }
  const error = APP_ERRORS_OF_REFUSALS[result.status];

  return error ? { error } : null;
};

// Loaded on first use: the database stays out of the way of the website's
// return and code page, which import this module.
const loadQueries = () =>
  import("@/server/modules/auth/external/queries/app-attempts");

export type AppSignInOfBrowser = {
  redirect: string;
  ticketHash: string | null;
  /** What to tell the app when the code page cannot go on. */
  goneError: AppSignInError;
};

/**
 * The attempt of the app this browser holds, expired or not: it only says
 * where the app is, to report a failure to it.
 */
export const findAppSignInOfBrowser = async (
  browserSecret: string | undefined
): Promise<AppSignInOfBrowser | null> => {
  if (!isSecretShaped(browserSecret)) {
    return null;
  }
  const { findAppAttemptByBrowser } = await loadQueries();
  const attempt = await findAppAttemptByBrowser(hashToken(browserSecret));
  const app = attempt && readAppAttempt(attempt);
  if (!app) {
    return null;
  }
  const isOver =
    attempt.ticketHash !== null || attempt.expiresAt.getTime() <= Date.now();

  return {
    redirect: app.redirect,
    ticketHash: attempt.ticketHash,
    // Still open: a flag was switched off under it.
    goneError: isOver ? "expired" : "unavailable",
  };
};

/**
 * For a return that was refused: the app's address of the trip its `state`
 * belongs to, and that `state` is spent. Never by the browser cookie: a later
 * trip replaces it, and a stray return of a website's trip must not end in the
 * app, nor be spent.
 */
export const endStrayAppTrip = async (
  state: string | null
): Promise<string | null> => {
  if (!isSecretShaped(state)) {
    return null;
  }
  const { findAppAttemptByState, spendAppState } = await loadQueries();
  const stateHash = hashToken(state);
  await spendAppState(stateHash, new Date());
  const attempt = await findAppAttemptByState(stateHash);

  return (attempt && readAppAttempt(attempt)?.redirect) ?? null;
};

/**
 * Without a cookie: the page loader sends a browser here when its app's attempt
 * cannot go on. One that still can is left alone.
 */
const resolveGone = async (
  browserSecret: string | undefined,
  found: AppSignInOfBrowser
): Promise<AppReturnTarget | null> => {
  const { findStepAttempt } = await import(
    "@/server/modules/auth/external/sign-in-step"
  );

  return (await findStepAttempt(browserSecret))
    ? null
    : { redirect: found.redirect, result: { error: found.goneError } };
};

/**
 * What the app of this browser's attempt is told: only when the attempt is the
 * app's and, for a code, the code is that attempt's own.
 */
export const resolveAppReturn = async ({
  browserSecret,
  value,
}: {
  browserSecret: string | undefined;
  value: string | undefined;
}): Promise<AppReturnTarget | null> => {
  const found = await findAppSignInOfBrowser(browserSecret);
  if (!found) {
    return null;
  }
  if (!value) {
    return await resolveGone(browserSecret, found);
  }
  const [kind, payload = ""] = value.split(SEPARATOR);
  if (kind === "error" && isAppSignInError(payload)) {
    return { redirect: found.redirect, result: { error: payload } };
  }

  return kind === "code" &&
    isSecretShaped(payload) &&
    hashToken(payload) === found.ticketHash
    ? { redirect: found.redirect, result: { code: payload } }
    : null;
};
