import type { SubscriptionDto } from "@/client/shared/api/types";
import {
  type BalanceViewState,
  deriveBalanceViewState,
  type SubscriptionUiState,
} from "@/server/modules/subscription/subscription-state";

const KNOWN_UI_STATES: ReadonlySet<string> = new Set<SubscriptionUiState>([
  "active",
  "cancelled",
  "past_due",
  "none",
]);

/**
 * The state the account home renders: what the API says about the subscription
 * (`state`, already decided on the server) with the balance layered on top. A
 * state a newer server adds reads as the free tier.
 */
export const resolveBalanceViewState = (
  subscription: SubscriptionDto | null,
  balanceTotalMinor: number
): BalanceViewState => {
  const uiState: SubscriptionUiState =
    subscription && KNOWN_UI_STATES.has(subscription.state)
      ? (subscription.state as SubscriptionUiState)
      : "none";

  return deriveBalanceViewState({ uiState, balanceTotal: balanceTotalMinor });
};
