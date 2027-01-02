import { toSubscriptionDto } from "@/server/api/v1/_mappers/billing";
import type { SubscriptionDto } from "@/server/api/v1/_schemas/billing";
import { readRetentionDiscountFlag } from "@/server/http/read-retention-discount-flag";
import {
  type DiscountOffer,
  getDiscountOffer,
} from "@/server/modules/subscription/discount/get-discount-offer";
import { getSubscriptionSummary } from "@/server/modules/subscription/get-subscription-summary";
import { withTimeout } from "@/server/with-timeout";

/** The flag and the offer together: cancelling never waits longer for them. */
export const DISCOUNT_OFFER_TIMEOUT_MS = 1500;

/** The flag is asked last: an account with no offer never waits for it. */
const findOffer = async (userId: string): Promise<DiscountOffer | null> => {
  const offer = await getDiscountOffer(userId);

  return offer && (await readRetentionDiscountFlag(userId)) ? offer : null;
};

/** An offer that cannot be read is no offer, never a failed page. */
const readOffer = async (userId: string): Promise<DiscountOffer | null> => {
  try {
    return await withTimeout(findOffer(userId), DISCOUNT_OFFER_TIMEOUT_MS);
  } catch (error) {
    console.warn("[retention-discount] could not read the offer", {
      userId,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return null;
  }
};

/** The caller's subscription with the discount they may be offered. */
export const loadSubscription = async (
  userId: string
): Promise<SubscriptionDto | null> => {
  const [summary, offer] = await Promise.all([
    getSubscriptionSummary({ userId }),
    readOffer(userId),
  ]);

  return summary ? toSubscriptionDto(summary, offer) : null;
};
