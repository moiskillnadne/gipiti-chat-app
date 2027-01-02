import {
  formatChargeAmount,
  scopeDiscountTexts,
} from "@/app/account/subscription/_lib/discount-texts";
import { formatPlanPrice } from "@/app/account/subscription/_lib/plan-price";
import type { SubscriptionDto } from "@/client/shared/api/types";
import { formatMoneyOrDash } from "@/lib/billing/format-money";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDayMonth } from "@/lib/utils/format-billing";

const LAST_DIGITS = /(\d{4})\s*$/;

export type PastDueText = { title: string; body: string };

/** The texts of the failed-payment block: what, which card, and the retry. */
export const buildPastDue = ({
  subscription,
  minorUnits,
  now,
  t,
}: {
  subscription: SubscriptionDto;
  minorUnits: number;
  now: Date;
  /** Scoped to the `account` namespace. */
  t: TranslateFn;
}): PastDueText => {
  const digits = subscription.cardMask?.match(LAST_DIGITS)?.[1];
  const retryDate = subscription.nextPayment
    ? new Date(subscription.nextPayment.date)
    : null;
  const retryText =
    retryDate && retryDate.getTime() > now.getTime()
      ? t("pastDue.retry", { date: formatRuDayMonth(retryDate) })
      : t("pastDue.retrySoon");

  const body = digits
    ? `${t("pastDue.card", { digits })} ${retryText}`
    : retryText;
  const { discount, price } = subscription;

  if (!(discount && price)) {
    return {
      title: t("pastDue.title", {
        price: formatMoneyOrDash(price, minorUnits),
      }),
      body,
    };
  }

  const tDiscount = scopeDiscountTexts(t, "subscription.discount");
  const charge = formatChargeAmount({
    discount,
    full: price,
    minorUnits,
    t: tDiscount,
  });
  // Another card buys anew, at the full price.
  const fullPriceNote = tDiscount("pastDue", {
    full: formatPlanPrice(price, minorUnits),
  });

  return {
    title: t("pastDue.title", { price: charge }),
    body: `${body} ${fullPriceNote}`,
  };
};
