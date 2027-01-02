import type { CancelOffer } from "@/app/account/subscription/_components/manage-types";
import type { TranslateFn } from "@/lib/i18n/translate";
import {
  type DiscountDto,
  discountPercent,
  formatDay,
  formatDayList,
} from "./discount-texts";
import { periodText } from "./period-text";
import { formatPlanPrice } from "./plan-price";

/** `t` everywhere here is scoped to `account.subscription.discount`. */
const amountsOf = (offer: CancelOffer) => ({
  price: formatPlanPrice(offer.price, offer.minorUnits),
  full: formatPlanPrice(offer.fullPrice, offer.minorUnits),
  period: periodText(offer.billingPeriod),
});

/** The card that offers the discount. */
export const buildOfferCard = (
  offer: CancelOffer,
  t: TranslateFn
): { title: string; lines: string[] } => {
  const { price, full, period } = amountsOf(offer);

  return {
    title: t("offerTitle", {
      percent: discountPercent(offer.price, offer.fullPrice),
    }),
    lines: [
      t("offerNothingNow"),
      t("offerCharges", {
        dates: formatDayList(offer.chargeDates),
        price,
        full,
      }),
      t("offerBalance", { full }),
      t("offerAfter", {
        date: formatDay(offer.fullPriceDate),
        full,
        period,
      }),
      t("offerOnce"),
    ],
  };
};

/** What the accept switched on; the offer's own dates when it says nothing. */
export const buildAcceptedLines = (
  offer: CancelOffer,
  discount: DiscountDto | null,
  t: TranslateFn
): string[] => {
  const schedule = discount ?? offer;
  const { full, period } = amountsOf(offer);
  const price = formatPlanPrice(schedule.price, offer.minorUnits);
  const [first, ...later] = schedule.chargeDates;

  return [
    t("acceptedFirst", { date: formatDay(first), price, full }),
    ...(later.length > 0
      ? [t("acceptedNext", { dates: formatDayList(later) })]
      : []),
    t("acceptedAfter", {
      date: formatDay(schedule.fullPriceDate),
      full,
      period,
    }),
    t("acceptedCancel"),
  ];
};

export const buildRefusedText = (offer: CancelOffer, t: TranslateFn): string =>
  t("refused", {
    date: formatDay(offer.chargeDates[0]),
    full: amountsOf(offer).full,
  });
