import { findLatestConsent } from "@/server/modules/email-preferences/queries/consents";

export type Subscription = {
  isSubscribed: boolean;
  /** When the consent in force was given; null when not subscribed. */
  consentedAt: Date | null;
};

/**
 * What the account has agreed to. Says nothing about eligibility or a stop:
 * `stopEmails` withdraws the consent itself.
 */
export const getSubscription = async (
  userId: string
): Promise<Subscription> => {
  const latest = await findLatestConsent(userId);

  return latest?.isGranted
    ? { isSubscribed: true, consentedAt: latest.createdAt }
    : { isSubscribed: false, consentedAt: null };
};
