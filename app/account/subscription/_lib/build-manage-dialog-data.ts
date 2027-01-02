import type {
  CancelDialogData,
  ResumeDialogData,
} from "@/app/account/subscription/_components/manage-types";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDate, formatRuDayMonth } from "@/lib/utils/format-billing";
import { isPaidPeriodOver } from "./cancel-texts";
import { formatDay, formatDayList } from "./discount-texts";
import { periodText } from "./period-text";
import { formatPlanPrice } from "./plan-price";

/** The strings the cancel and resume dialogs are opened with. */
export const buildManageDialogData = ({
  subscription,
  balance,
  priceText,
  formatAmount,
  minorUnits,
  now,
  t,
}: {
  subscription: SubscriptionDto;
  balance: BalanceDto | null;
  /** The plan price as the page shows it. */
  priceText: string;
  /** How the page shows an amount of the balance. */
  formatAmount: (amountMinor: number) => string;
  minorUnits: number;
  now: Date;
  /** Scoped to `account.subscription.discount`. */
  t: TranslateFn;
}): { cancelData: CancelDialogData; resumeData: ResumeDialogData } => {
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const periodEndFull = formatRuDate(periodEnd);
  // A topup pool at or below zero (API debt) has nothing that "stays".
  const topupMinor = balance?.topup.amountMinor ?? 0;
  const { cardMask } = subscription;
  // The server still calls it active, but there is no access left to promise.
  const isRenewalOverdue =
    subscription.state === "active" && periodEnd.getTime() <= now.getTime();

  const isPeriodOver =
    isRenewalOverdue ||
    isPaidPeriodOver({ state: subscription.state, periodEnd, now });
  const { discount, discountOffer, price } = subscription;
  const discountPrice = discount
    ? formatPlanPrice(discount.price, minorUnits)
    : null;

  return {
    cancelData: {
      dateFull: periodEndFull,
      dateShort: formatRuDayMonth(periodEnd),
      subAmount: formatAmount(balance?.subscription.amountMinor ?? 0),
      topupAmount: topupMinor > 0 ? formatAmount(topupMinor) : null,
      cardMask,
      isPeriodOver,
      isRenewalOverdue,
      // Nothing to keep once the period is over: there is no resume then.
      discountText:
        discount && discountPrice && !isPeriodOver
          ? t("cancelLine", {
              count: discount.chargesLeft,
              price: discountPrice,
              date: formatRuDayMonth(periodEnd),
            })
          : null,
      offer:
        discountOffer && !isPeriodOver
          ? {
              ...discountOffer,
              billingPeriod: subscription.billingPeriod,
              minorUnits,
            }
          : null,
    },
    resumeData: {
      dateFull: periodEndFull,
      priceText: discountPrice ?? priceText,
      cardMask,
      discountText:
        discount && price
          ? t("resumeDialog", {
              count: discount.chargesLeft,
              dates: formatDayList(discount.chargeDates),
              date: formatDay(discount.fullPriceDate),
              full: formatPlanPrice(price, minorUnits),
              period: periodText(subscription.billingPeriod),
            })
          : null,
    },
  };
};
