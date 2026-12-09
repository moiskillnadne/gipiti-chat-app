import {
  DEFAULT_CURRENCY_CODE,
  RUB_MINOR_UNITS,
} from "@/lib/billing/constants";
import { getBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  type BilingualText,
  buildInsufficientBalanceText,
  buildKeySpendLimitText,
  type MoneyFormat,
} from "@/server/modules/public-api/refusal-texts";

/**
 * The numbers of a money refusal, taken from the budget reservation that
 * refused (no second read). Any figure may be null when the code does not
 * have it. `currencyCode` null means the reservation had none: the account's
 * balance is read as a fallback.
 */
export type MoneyRefusalFigures =
  | {
      code: "insufficient_balance";
      currencyCode: string | null;
      /** May be negative (API debt). */
      availableMinor: number | null;
      requiredMinor: number | null;
    }
  | {
      code: "key_spend_limit_reached";
      currencyCode: string | null;
      limitMinor: number | null;
      spentMinor: number | null;
      requiredMinor: number | null;
    };

const FALLBACK_FORMAT: MoneyFormat = {
  currencyCode: DEFAULT_CURRENCY_CODE,
  minorUnits: RUB_MINOR_UNITS,
};

/** RUB needs no query; another currency reads its exponent. */
const readFormat = async (currencyCode: string): Promise<MoneyFormat> => ({
  currencyCode,
  minorUnits:
    currencyCode === DEFAULT_CURRENCY_CODE
      ? RUB_MINOR_UNITS
      : await getMinorUnits(currencyCode),
});

const readFallbackBalance = async (
  userId: string
): Promise<{ availableMinor: number | null; format: MoneyFormat }> => {
  const balance = await getBalance(userId);
  if (!balance) {
    return { availableMinor: null, format: FALLBACK_FORMAT };
  }

  return {
    availableMinor: balance.total,
    format: await readFormat(balance.currencyCode),
  };
};

/**
 * The text of a money refusal with the reservation's figures, formatted with
 * the currency's minor units. A failed read of the exponent or of the fallback
 * balance is logged and the text goes out without that number: the refusal
 * itself must not turn into a 500.
 */
export const buildMoneyRefusalText = async ({
  figures,
  userId,
}: {
  figures: MoneyRefusalFigures;
  userId: string;
}): Promise<BilingualText> => {
  let format = FALLBACK_FORMAT;
  let fallbackAvailable: number | null = null;
  try {
    if (figures.currencyCode) {
      format = await readFormat(figures.currencyCode);
    } else if (figures.code === "insufficient_balance") {
      const balance = await readFallbackBalance(userId);
      format = balance.format;
      fallbackAvailable = balance.availableMinor;
    }
  } catch (error) {
    console.error("[public-api] could not read the balance for a refusal", {
      userId,
      error: error instanceof Error ? error.name : "unknown error",
    });
  }

  if (figures.code === "insufficient_balance") {
    return buildInsufficientBalanceText({
      availableMinor: figures.availableMinor ?? fallbackAvailable,
      requiredMinor: figures.requiredMinor,
      format,
    });
  }

  return buildKeySpendLimitText({
    limitMinor: figures.limitMinor,
    spentMinor: figures.spentMinor,
    requiredMinor: figures.requiredMinor,
    format,
  });
};
