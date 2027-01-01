import { ANDROID_SIGN_IN_URL } from "@/lib/app-links/android-app";
import type { SignInResultCode } from "@/lib/auth/external-sign-in-paths";
import type { SignInAttempt } from "@/server/db/schema";
import type { SignupPlatform } from "@/server/modules/users/signup-platform";

// Sign-in started by the mobile app: what it may ask for, how the attempt
// remembers it and where its browser is sent back.

export type AppPlatform = Extract<SignupPlatform, "ios" | "android">;

/**
 * The only address a browser is sent to, by platform; compared whole, never by
 * prefix. Android has the verified https link alone, which Android opens by
 * itself only in the app signed with our key. iOS has only the custom scheme,
 * which any app can claim, so its flag stays off (`configuration.ts`).
 */
const APP_REDIRECTS: Record<AppPlatform, readonly string[]> = {
  ios: ["gipiti://sign-in"],
  android: [ANDROID_SIGN_IN_URL],
};

/** 32 bytes of SHA-256 in base64url: the S256 method, no other. */
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * `SignInAttempt` has no column for the platform. An attempt of the app has no
 * page to return to, so `return_to` holds it, in a form no website path has.
 */
const STORED_PLATFORMS: Record<string, AppPlatform> = {
  "app:ios": "ios",
  "app:android": "android",
};

export type AppSignIn = {
  redirect: string;
  challenge: string;
  platform: AppPlatform;
};

/**
 * Where a browser is sent once the code step of an app's attempt is over. The
 * path ends in `/callback` so that the `no-referrer` rule of
 * `lib/http/security-headers.ts` covers it.
 */
export const APP_RETURN_PATH = "/api/sign-in/app-return/callback";

const APP_SIGN_IN_ERRORS = [
  "cancelled",
  "unavailable",
  "expired",
  "rate_limited",
] as const;

export type AppSignInError = (typeof APP_SIGN_IN_ERRORS)[number];

export const isAppSignInError = (value: string): value is AppSignInError =>
  (APP_SIGN_IN_ERRORS as readonly string[]).includes(value);

const toPlatform = (value: string | null): AppPlatform | null =>
  value === "ios" || value === "android" ? value : null;

const isAllowedRedirect = (
  value: string | null,
  platform: AppPlatform
): value is string => value !== null && APP_REDIRECTS[platform].includes(value);

/** What the app asked for at the start, or null when any part of it is wrong. */
export const parseAppSignIn = (query: URLSearchParams): AppSignIn | null => {
  const redirect = query.get("app_redirect");
  const challenge = query.get("app_challenge");
  const platform = toPlatform(query.get("platform"));

  return platform &&
    isAllowedRedirect(redirect, platform) &&
    challenge !== null &&
    CHALLENGE_PATTERN.test(challenge)
    ? { redirect, challenge, platform }
    : null;
};

export const toStoredAppSignIn = ({
  redirect,
  challenge,
  platform,
}: AppSignIn): {
  appRedirect: string;
  appChallenge: string;
  returnTo: string;
} => ({
  appRedirect: redirect,
  appChallenge: challenge,
  returnTo: `app:${platform}`,
});

/** True for every attempt the app started, whether or not it is still good. */
export const isAppAttempt = ({
  appRedirect,
}: Pick<SignInAttempt, "appRedirect">): boolean =>
  typeof appRedirect === "string";

/**
 * What the app's attempt holds, checked again. Null for a website's attempt
 * and for one whose stored values are not ours.
 */
export const readAppAttempt = ({
  appRedirect,
  appChallenge,
  returnTo,
}: Pick<
  SignInAttempt,
  "appRedirect" | "appChallenge" | "returnTo"
>): AppSignIn | null => {
  const platform = STORED_PLATFORMS[returnTo ?? ""];

  return platform && isAllowedRedirect(appRedirect, platform) && appChallenge
    ? { redirect: appRedirect, challenge: appChallenge, platform }
    : null;
};

/** The reasons of the website's sign-in as the app knows them. */
export const toAppSignInError = (code: SignInResultCode): AppSignInError =>
  code === "cancelled" || code === "expired" || code === "rate_limited"
    ? code
    : "unavailable";

/** `redirect` must come from `parseAppSignIn` or `readAppAttempt`. */
export const buildAppReturnUrl = (
  redirect: string,
  result: { code: string } | { error: AppSignInError }
): string => `${redirect}?${new URLSearchParams(result).toString()}`;
