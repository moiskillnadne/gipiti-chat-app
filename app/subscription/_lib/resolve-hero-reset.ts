import type { TranslateFn } from "@/lib/i18n/translate";
import {
  formatRuDayMonth,
  formatRuDayMonthShort,
} from "@/lib/utils/format-billing";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";

const NO_DATE_TEXT = "—";

export type HeroReset = { tag: string; text: string };

/** The reset tag and caption of the subscription pool in the balance hero. */
export const resolveHeroReset = ({
  state,
  periodEnd,
  t,
}: {
  state: BalanceViewState;
  periodEnd: Date | null;
  t: TranslateFn;
}): HeroReset => {
  if (state === "active" || state === "low") {
    return {
      tag: periodEnd ? formatRuDayMonthShort(periodEnd) : NO_DATE_TEXT,
      text: t("resetText.onRenewal"),
    };
  }
  if (state === "cancelled") {
    return {
      tag: periodEnd ? formatRuDayMonthShort(periodEnd) : NO_DATE_TEXT,
      text: t("resetText.burnsOn", {
        date: periodEnd ? formatRuDayMonth(periodEnd) : NO_DATE_TEXT,
      }),
    };
  }
  if (state === "past_due") {
    return { tag: t("resetText.pausedTag"), text: t("resetText.nothing") };
  }

  return { tag: NO_DATE_TEXT, text: t("resetText.noSub") };
};
