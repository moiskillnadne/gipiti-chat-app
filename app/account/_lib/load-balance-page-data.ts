import type {
  BalanceDto,
  SpendHistoryDto,
  SubscriptionDto,
  TopupBoundsDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";

/** How many recent chats the history card lists (the endpoint's own default). */
const SPEND_HISTORY_LIMIT = 6;

export type BalancePageData = {
  balance: BalanceDto | null;
  subscription: SubscriptionDto | null;
  spendHistory: SpendHistoryDto;
  topup: TopupBoundsDto;
  /** The new-user bonuses are not credited to this account. */
  isSignupBonusWithheld: boolean;
};

export type BalanceSummary = Omit<BalancePageData, "spendHistory">;

/**
 * The balance, the subscription and the user (for the top-up bounds and whether
 * the sign-up bonuses are withheld), read in parallel from `/api/v1` as the
 * cookie's user. The account home needs no more than this.
 */
export const loadBalanceSummary = (): Promise<BalanceSummary> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    const [balance, subscription, me] = await Promise.all([
      api.me.billing.balance.get(),
      api.me.subscription.get(),
      api.me.get(),
    ]);

    return {
      balance: balance.balance,
      subscription: subscription.subscription,
      topup: me.topup,
      isSignupBonusWithheld: me.signupBonuses === "withheld",
    };
  });
};

/** Everything the balance page reads: the summary and the per-chat spend. */
export const loadBalancePageData = async (): Promise<BalancePageData> => {
  const api = createServerCaller();
  const [summary, spendHistory] = await Promise.all([
    loadBalanceSummary(),
    withLoginRedirect(() =>
      api.me.billing.spendHistory.get({ limit: SPEND_HISTORY_LIMIT })
    ),
  ]);

  return { ...summary, spendHistory };
};
