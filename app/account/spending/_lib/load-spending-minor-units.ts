import { getMinorUnits } from "@/server/modules/billing/currencies";
import { getSpendingCurrency } from "@/server/modules/billing/get-spending-currency";

const DEFAULT_MINOR_UNITS = 2;

/**
 * The exponent of the currency the spend is in, which no endpoint tells a
 * client. A read that fails leaves the usual two digits.
 */
export const loadSpendingMinorUnits = async (
  userId: string
): Promise<number> => {
  try {
    return await getMinorUnits(await getSpendingCurrency(userId));
  } catch (error) {
    console.error("[account] Could not read the currency of the spend", {
      userId,
      error,
    });

    return DEFAULT_MINOR_UNITS;
  }
};
