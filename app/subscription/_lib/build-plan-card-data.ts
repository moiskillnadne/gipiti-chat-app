import {
  getPriceSuffix,
  toBillingPeriodKey,
} from "@/app/account/subscription/_lib/billing-period";
import type { SubscriptionDto } from "@/client/shared/api/types";
import { formatMoney, formatMoneyOrDash } from "@/lib/billing/format-money";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDateTime, formatRuDayTime } from "@/lib/utils/format-billing";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import type { PlanCardData } from "../_components/plan-card";

/**
 * The plan card's strings, from the subscription the API returned. The next
 * payment is the API's: none for a cancelled subscription, the retry (with no
 * amount) for a past-due one.
 */
export const buildPlanCardData = ({
  subscription,
  state,
  minorUnits,
  now,
  t,
}: {
  subscription: SubscriptionDto;
  state: BalanceViewState;
  minorUnits: number;
  now: Date;
  t: TranslateFn;
}): PlanCardData => {
  const periodKey = toBillingPeriodKey(subscription.billingPeriod);
  const { nextPayment } = subscription;
  const nextPaymentDate = nextPayment ? new Date(nextPayment.date) : null;
  const isPastDue = state === "past_due";

  let nextPaymentText: string | null = null;
  if (nextPaymentDate) {
    nextPaymentText = isPastDue
      ? formatRuDayTime(nextPaymentDate, now)
      : formatRuDateTime(nextPaymentDate);
  }

  return {
    displayName: subscription.displayName ?? "",
    planTag: t(`plan.period.${periodKey}`),
    formattedPrice: `${formatMoneyOrDash(subscription.price, minorUnits)}${getPriceSuffix(periodKey)}`,
    nextPaymentLabel: isPastDue ? t("plan.nextRetry") : t("plan.nextPayment"),
    nextPaymentDate: nextPaymentText,
    nextPaymentAmount: nextPayment?.amount
      ? formatMoney(nextPayment.amount, minorUnits)
      : null,
    cardMask: subscription.cardMask,
  };
};
