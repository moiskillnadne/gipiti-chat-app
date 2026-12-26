import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getBalance } from "@/server/modules/billing/balance";

/**
 * The currency a month's spend is shown in: the balance's. A user without a
 * balance row has no debits, so the default only labels zeros.
 */
export const getSpendingCurrency = async (userId: string): Promise<string> => {
  const balance = await getBalance(userId);

  return balance?.currencyCode ?? DEFAULT_CURRENCY_CODE;
};
