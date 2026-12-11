import type {
  BalanceDto,
  SpendHistoryDto,
  SubscriptionDto,
  TopupBoundsDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "./with-login-redirect";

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

/**
 * Everything the balance page reads from `/api/v1`, in one round of parallel
 * calls: the balance, the subscription, the per-chat spend and the user (for
 * the top-up bounds and whether the sign-up bonuses are withheld). The calls run in this process as the cookie's user.
 */
export const loadBalancePageData = (): Promise<BalancePageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    const [balance, subscription, spendHistory, me] = await Promise.all([
      api.me.billing.balance.get(),
      api.me.subscription.get(),
      api.me.billing.spendHistory.get({ limit: SPEND_HISTORY_LIMIT }),
      api.me.get(),
    ]);

    return {
      balance: balance.balance,
      subscription: subscription.subscription,
      spendHistory,
      topup: me.topup,
      isSignupBonusWithheld: me.signupBonuses === "withheld",
    };
  });
};
