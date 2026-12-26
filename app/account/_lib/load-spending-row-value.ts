import { unstable_rethrow } from "next/navigation";
import { currencySymbol, splitMoney } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import type { SectionValue } from "./account-sections";

/**
 * What the «Расходы» row shows: the month's spend in whole units, «пока нет»
 * without any. It never throws: the row then has no value.
 */
export const loadSpendingRowValue = async (): Promise<SectionValue | null> => {
  try {
    const { month, total } = await createServerCaller().me.billing.spending.get(
      {}
    );
    const t = await getTranslations("account.spending");

    if (total.amountMinor === 0) {
      return { text: t("rowNone") };
    }

    const minorUnits = await getMinorUnits(total.currencyCode);
    const factor = 10 ** minorUnits;
    const symbol = currencySymbol(total.currencyCode);
    const rounded = Math.round(total.amountMinor / factor) * factor;
    const amount =
      total.amountMinor < factor
        ? t("lessThanOne", { symbol })
        : `${splitMoney(rounded, minorUnits).whole} ${symbol}`;
    const monthName = t(`monthIn.m${month.slice(5)}`);

    return {
      text: t("rowValue", { amount, month: monthName }),
      shortText: amount,
    };
  } catch (error) {
    // Next's own control flow is not a failure of the row.
    unstable_rethrow(error);
    console.error("[account] Could not read the month's spend", error);

    return null;
  }
};
