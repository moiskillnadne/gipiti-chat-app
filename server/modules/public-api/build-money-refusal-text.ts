import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  type BilingualText,
  buildInsufficientBalanceText,
  buildKeySpendLimitText,
  type MoneyFormat,
} from "@/server/modules/public-api/refusal-texts";

export type MoneyRefusalCode =
  | "insufficient_balance"
  | "key_spend_limit_reached";

const FALLBACK_FORMAT: MoneyFormat = {
  currencyCode: DEFAULT_CURRENCY_CODE,
  minorUnits: 2,
};

type MoneyContext = { balanceMinor: number | null; format: MoneyFormat };

const readMoneyContext = async (userId: string): Promise<MoneyContext> => {
  const balance = await getBalance(userId);
  if (!balance) {
    return { balanceMinor: null, format: FALLBACK_FORMAT };
  }

  return {
    balanceMinor: balance.total,
    format: {
      currencyCode: balance.currencyCode,
      minorUnits: await getMinorUnits(balance.currencyCode),
    },
  };
};

/**
 * The text of a money refusal with the current numbers: the balance (it may be
 * negative while the account is in API debt) or the key's monthly limit, both
 * formatted with the currency's minor units. Read on the refusal path only. A
 * failed read is logged and the text goes out without the number: the refusal
 * itself must not turn into a 500.
 */
export const buildMoneyRefusalText = async ({
  code,
  userId,
  spendLimitMinor,
}: {
  code: MoneyRefusalCode;
  userId: string;
  /** The key's monthly limit in minor units; null when it has none. */
  spendLimitMinor: number | null;
}): Promise<BilingualText> => {
  let context: MoneyContext = { balanceMinor: null, format: FALLBACK_FORMAT };
  try {
    context = await readMoneyContext(userId);
  } catch (error) {
    console.error("[public-api] could not read the balance for a refusal", {
      userId,
      error: error instanceof Error ? error.name : "unknown error",
    });
  }

  return code === "insufficient_balance"
    ? buildInsufficientBalanceText({
        balanceMinor: context.balanceMinor,
        format: context.format,
      })
    : buildKeySpendLimitText({
        limitMinor: spendLimitMinor,
        format: context.format,
      });
};
