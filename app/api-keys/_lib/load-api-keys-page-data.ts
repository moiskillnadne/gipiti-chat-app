import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import type {
  ApiKeyListDto,
  BillingBalanceDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { isTopupEnabled } from "@/server/flags";

export type ApiKeysPageData = {
  apiKeys: ApiKeyListDto;
  balance: BillingBalanceDto["balance"];
  /** The flag is on and the top-up bounds are known for this user. */
  canTopUp: boolean;
};

/**
 * Everything the keys page reads from `/api/v1`, in one round of parallel
 * calls: the keys with the access state, and the balance (for the gate and the
 * top bar). The calls run in this process as the cookie's user.
 */
export const loadApiKeysPageData = (): Promise<ApiKeysPageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    const [apiKeys, balance, me, isTopupOn] = await Promise.all([
      api.me.apiKeys.list(),
      api.me.billing.balance.get(),
      api.me.get(),
      isTopupEnabled(),
    ]);

    return {
      apiKeys,
      balance: balance.balance,
      canTopUp: isTopupOn && me.topup !== null,
    };
  });
};
