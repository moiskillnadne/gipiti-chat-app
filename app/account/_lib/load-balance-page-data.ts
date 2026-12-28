import type {
  BalanceDto,
  SubscriptionDto,
  TopupBoundsDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";

export type BalanceSummary = {
  balance: BalanceDto | null;
  subscription: SubscriptionDto | null;
  topup: TopupBoundsDto;
  /** The new-user bonuses are not credited to this account. */
  isSignupBonusWithheld: boolean;
  /** The next payment still earns the invited friend's bonus. */
  hasFirstPaymentBonus: boolean;
};

/**
 * The balance, the subscription and the user (for the top-up bounds and whether
 * the sign-up bonuses are withheld), read in parallel from `/api/v1` as the
 * cookie's user, for the account home.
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
      hasFirstPaymentBonus: Boolean(me.firstPaymentBonus),
    };
  });
};
