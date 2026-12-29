import { SIGN_IN_RESULT_CODES } from "@/lib/auth/external-sign-in-paths";
import {
  EXTERNAL_PROVIDER_IDS,
  type ExternalProviderId,
} from "@/server/modules/auth/external/provider-id";

/**
 * Tells the page how a sign-in through a service ended, for analytics: the
 * server redirects, so the browser cannot know by itself. Readable by scripts,
 * short-lived, read once and deleted. Every part is from a fixed list: no
 * personal data.
 */
export const SIGN_IN_RESULT_COOKIE_NAME = "gipiti_signin_result";
export const SIGN_IN_RESULT_COOKIE_MAX_AGE_SECONDS = 120;

const OUTCOMES = ["success", ...SIGN_IN_RESULT_CODES] as const;

export type SignInResult = {
  outcome: (typeof OUTCOMES)[number];
  method: ExternalProviderId;
  isNewAccount: boolean;
};

export const serializeSignInResult = ({
  outcome,
  method,
  isNewAccount,
}: SignInResult): string =>
  `${outcome}.${method}.${isNewAccount ? "new" : "known"}`;

export const parseSignInResult = (
  value: string | null | undefined
): SignInResult | null => {
  const [rawOutcome, rawMethod, rawAccount] = value?.split(".") ?? [];
  const outcome = OUTCOMES.find((known) => known === rawOutcome);
  const method = EXTERNAL_PROVIDER_IDS.find((known) => known === rawMethod);

  if (
    !(outcome && method && (rawAccount === "new" || rawAccount === "known"))
  ) {
    return null;
  }

  return { outcome, method, isNewAccount: rawAccount === "new" };
};
