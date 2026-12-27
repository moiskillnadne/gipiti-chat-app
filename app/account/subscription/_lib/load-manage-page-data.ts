import type {
  BalanceDto,
  CardPaymentDto,
  SubscriptionDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";
import { PAYMENT_HISTORY_LIMIT } from "./payment-history-limit";

export type ManagePageData = {
  subscription: SubscriptionDto | null;
  /** For the amounts the cancel and resume dialogs show. */
  balance: BalanceDto | null;
  payments: CardPaymentDto[];
  /** Where the charges after `payments` start; null when there are none. */
  paymentsNextCursor: string | null;
};

/**
 * What the manage page reads from `/api/v1`, in parallel: the subscription,
 * the balance and the latest card charges.
 */
export const loadManagePageData = (): Promise<ManagePageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    const [subscription, balance, payments] = await Promise.all([
      api.me.subscription.get(),
      api.me.billing.balance.get(),
      api.me.billing.payments.list({ limit: PAYMENT_HISTORY_LIMIT }),
    ]);

    return {
      subscription: subscription.subscription,
      balance: balance.balance,
      payments: payments.items,
      paymentsNextCursor: payments.nextCursor,
    };
  });
};
