import type { MoneyDto, SubscriptionDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDayMonth } from "@/lib/utils/format-billing";
import { formatPlanAmount, formatPlanPrice } from "./plan-price";

export type DiscountDto = NonNullable<SubscriptionDto["discount"]>;

const DATE_LIST = new Intl.ListFormat("ru", { type: "conjunction" });

/** The translator of `account.subscription.discount`, from an outer one. */
export const scopeDiscountTexts =
  (t: TranslateFn, prefix: string): TranslateFn =>
  (key, params) =>
    t(`${prefix}.${key}`, params);

export const formatDay = (isoDate: string): string =>
  formatRuDayMonth(new Date(isoDate));

/** «15 января, 15 февраля и 15 марта». */
export const formatDayList = (isoDates: readonly string[]): string =>
  DATE_LIST.format(isoDates.map(formatDay));

/** How much cheaper the discounted charge is, in whole percent. */
export const discountPercent = (price: MoneyDto, full: MoneyDto): number =>
  Math.round((1 - price.amountMinor / full.amountMinor) * 100);

/** The next charge as an amount: «699 или 999 ₽» while it is not known. */
export const formatChargeAmount = ({
  discount,
  full,
  minorUnits,
  t,
}: {
  discount: DiscountDto;
  full: MoneyDto;
  minorUnits: number;
  /** Scoped to `account.subscription.discount`. */
  t: TranslateFn;
}): string =>
  discount.status === "pending"
    ? t("either", {
        price: formatPlanAmount(discount.price, minorUnits),
        full: formatPlanPrice(full, minorUnits),
      })
    : formatPlanPrice(discount.price, minorUnits);

export type DiscountRow = {
  label: string;
  value: string;
  description: string | null;
};

/**
 * The page's row about a discount. A cancelled subscription keeps it for a
 * resume, whether or not the provider has confirmed it.
 */
export const buildDiscountRow = ({
  subscription,
  isCancelled,
  minorUnits,
  now,
  t,
}: {
  subscription: SubscriptionDto;
  isCancelled: boolean;
  minorUnits: number;
  now: Date;
  /** Scoped to `account.subscription.discount`. */
  t: TranslateFn;
}): DiscountRow | null => {
  const { discount, price: full } = subscription;
  if (!(discount && full)) {
    return null;
  }

  const label = t("rowLabel", {
    percent: discountPercent(discount.price, full),
  });
  const count = t("rowValue", { count: discount.chargesLeft });

  if (isCancelled) {
    return {
      label,
      value: count,
      description: t("rowCancelled", {
        date: formatDay(subscription.currentPeriodEnd),
      }),
    };
  }
  if (discount.status === "pending") {
    return { label, value: t("rowValuePending"), description: null };
  }

  const price = formatPlanPrice(discount.price, minorUnits);
  // While a charge is overdue the dates count from a day that has passed.
  const isOverdue = new Date(discount.chargeDates[0]) <= now;

  return {
    label,
    value: count,
    description: isOverdue
      ? t("rowPrice", { price })
      : t("rowText", {
          price,
          date: formatDay(discount.fullPriceDate),
          full: formatPlanPrice(full, minorUnits),
        }),
  };
};

/** What a resume keeps, said until the period ends. */
export const buildDiscountResumeNote = ({
  discount,
  periodEnd,
  minorUnits,
  t,
}: {
  discount: DiscountDto;
  periodEnd: string;
  minorUnits: number;
  /** Scoped to `account.subscription.discount`. */
  t: TranslateFn;
}): string =>
  t("resumeNote", {
    date: formatDay(periodEnd),
    count: discount.chargesLeft,
    price: formatPlanPrice(discount.price, minorUnits),
  });
