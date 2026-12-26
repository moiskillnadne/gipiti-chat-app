import { formatMoneyOrDash } from "@/app/subscription/_lib/format-money";
import type { SubscriptionDto } from "@/client/shared/api/types";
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

  return {
    title: t("pastDue.title", {
      price: formatMoneyOrDash(subscription.price, minorUnits),
    }),
    body: digits ? `${t("pastDue.card", { digits })} ${retryText}` : retryText,
  };
};
