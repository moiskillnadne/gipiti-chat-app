import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/** Where the code from the letter is entered, for an account that exists. */
export const LOGIN_CONFIRM_PATH = "/login/confirm";
/** Where the address is asked for when the service gave none. */
export const LOGIN_EMAIL_PATH = "/login/email";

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

/** `/login` with the reason a sign-in through a service did not happen. */
export const buildLoginResultPath = (
  code: SignInResultCode,
  provider: ExternalProviderId | null
): string => {
  const params = new URLSearchParams({
    signin: code,
    ...(provider && { via: provider }),
  });

  return `/login?${params.toString()}`;
};
