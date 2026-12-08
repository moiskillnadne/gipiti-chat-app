import { getLatestSubscription } from "@/server/modules/subscription/get-latest-subscription";
import { deriveSubscriptionUiState } from "@/server/modules/subscription/subscription-state";

/**
 * Whether the user's latest subscription still holds, as `GET /me/subscription`
 * would say it: its state is `active`, or `cancelled` with the paid period
 * still running. This is the one rule for "the account has a subscription"
 * (payment eligibility and API keys).
 */
export const holdsSubscription = async (userId: string): Promise<boolean> => {
  const latest = await getLatestSubscription(userId);
  const state = deriveSubscriptionUiState({
    subscription: latest?.subscription ?? null,
    plan: null,
  });

  return state === "active" || state === "cancelled";
};
