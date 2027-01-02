import { readLifecycleEmailsFlag } from "@/server/http/read-lifecycle-emails-flag";
import {
  isEligibleForLetters,
  isLettersAccount,
} from "@/server/modules/email-preferences/eligibility";
import { findLettersAccount } from "@/server/modules/email-preferences/queries/account";
import { findLatestConsent } from "@/server/modules/email-preferences/queries/consents";
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";

export type EmailPreferences = {
  isAvailable: boolean;
  isSubscribed: boolean;
  isEmailVerified: boolean;
  shouldOfferInChat: boolean;
  email: string | null;
};

/** The answer while the flag is off for the account. */
const NO_PREFERENCES: EmailPreferences = {
  isAvailable: false,
  isSubscribed: false,
  isEmailVerified: false,
  shouldOfferInChat: false,
  email: null,
};

/**
 * What the screens show about the letters, or null when the account does not
 * exist. Every chat calls this: with the flag off it costs no query, with it on
 * three single-row reads by index, sent together.
 */
export const loadEmailPreferences = async (
  userId: string
): Promise<EmailPreferences | null> => {
  if (!(await readLifecycleEmailsFlag(userId))) {
    return NO_PREFERENCES;
  }

  const [account, consent, state] = await Promise.all([
    findLettersAccount(userId),
    findLatestConsent(userId),
    findEmailState(userId),
  ]);

  if (!account) {
    return null;
  }

  const isAvailable = isLettersAccount(account) && !state?.stoppedAt;
  // Only for an address confirmed before the launch: a state row without a
  // series. Whoever is asked by the welcome letter is not asked here.
  const shouldOfferInChat =
    isAvailable &&
    isEligibleForLetters(account) &&
    !consent &&
    state !== undefined &&
    state.seriesStartedAt === null &&
    state.bannerClosedAt === null;

  return {
    isAvailable,
    isSubscribed: consent?.isGranted ?? false,
    isEmailVerified: account.emailVerified,
    shouldOfferInChat,
    email: account.email,
  };
};
