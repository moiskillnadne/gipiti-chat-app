import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/** Where the code from the letter is entered, for an account that exists. */
export const LOGIN_CONFIRM_PATH = "/login/confirm";
/** Where the address is asked for when the service gave none. */
export const LOGIN_EMAIL_PATH = "/login/email";

/** «Вход и данные», where linking from the account starts and ends. */
export const ACCOUNT_SECURITY_PATH = "/account/security";

/** What `/account/security?failed=<code>` may say. */
export const LINK_FAILURE_CODES = [
  "taken",
  "already_connected",
  "cancelled",
  "unavailable",
  "expired",
] as const;

export type LinkFailureCode = (typeof LINK_FAILURE_CODES)[number];

export const buildLinkedPath = (provider: ExternalProviderId): string =>
  `${ACCOUNT_SECURITY_PATH}?linked=${provider}`;

export const buildLinkFailurePath = (
  code: LinkFailureCode,
  provider: ExternalProviderId
): string => `${ACCOUNT_SECURITY_PATH}?failed=${code}&via=${provider}`;

/** What `/login?signin=<code>` may say. Never text from a service. */
export const SIGN_IN_RESULT_CODES = [
  "cancelled",
  "unavailable",
  "signup_closed",
  "rate_limited",
  "disposable_email",
  "expired",
] as const;

export type SignInResultCode = (typeof SIGN_IN_RESULT_CODES)[number];

export type ExternalSignInPurpose = "sign_in" | "link";

/** The address that sends the visitor to a service. */
export const buildExternalSignInStartPath = (
  provider: ExternalProviderId,
  {
    returnTo,
    purpose = "sign_in",
  }: { returnTo?: string | null; purpose?: ExternalSignInPurpose } = {}
): string => {
  const params = new URLSearchParams({
    ...(purpose === "link" && { purpose }),
    ...(returnTo && { return_to: returnTo }),
  });
  const query = params.toString();

  return `/api/sign-in/${provider}/start${query ? `?${query}` : ""}`;
};

/**
 * `/login` with the reason a sign-in through a service did not happen.
 * `callbackUrl` is where the visitor was going, already checked by the caller.
 */
export const buildLoginResultPath = (
  code: SignInResultCode,
  provider: ExternalProviderId | null,
  callbackUrl?: string | null
): string => {
  const params = new URLSearchParams({
    signin: code,
    ...(provider && { via: provider }),
    ...(callbackUrl && { callbackUrl }),
  });

  return `/login?${params.toString()}`;
};
