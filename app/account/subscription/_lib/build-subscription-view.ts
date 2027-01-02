import { formatExactMoney } from "@/app/account/_lib/format-exact-money";
import {
  getPriceSuffix,
  toBillingPeriodKey,
} from "@/app/account/subscription/_lib/billing-period";
import { isPaidPeriodOver } from "@/app/account/subscription/_lib/cancel-texts";
import {
  buildDiscountResumeNote,
  buildDiscountRow,
  type DiscountRow,
  scopeDiscountTexts,
} from "@/app/account/subscription/_lib/discount-texts";
import {
  formatPlanAmount,
  formatPlanPrice,
} from "@/app/account/subscription/_lib/plan-price";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import {
  formatBillingCycle,
  formatRuDateTime,
  formatRuDayMonth,
  formatRuTime,
} from "@/lib/utils/format-billing";

/** A subscription in one of these states has something to manage. */
export type ManagedState = "active" | "cancelled" | "past_due";

export const isManagedState = (state: string): state is ManagedState =>
  state === "active" || state === "cancelled" || state === "past_due";

export type SubscriptionView = {
  /** Null for a failed payment, which has its own block. */
  headline: { title: string; body: string } | null;
  plan: { name: string; description: string };
  cardText: string;
  pool: { amountText: string; description: string | null };
  /** The discount that still has charges ahead. */
  discount: DiscountRow | null;
  action: "cancel" | "resume";
  /** What the action under it will mean. */
  note: string;
};

type ViewInput = {
  subscription: SubscriptionDto;
  state: ManagedState;
  balance: BalanceDto | null;
  currencyCode: string;
  minorUnits: number;
  now: Date;
  /** Scoped to `account.subscription`. */
  t: TranslateFn;
  /** Scoped to `auth.subscription.manage`. */
  tManage: TranslateFn;
};

type Texts = Pick<SubscriptionView, "headline" | "note"> & {
  poolDescription: string | null;
};

/** What the next charge will be, or only that the period will go on. */
const buildChargeText = (
  { subscription, minorUnits, t }: ViewInput,
  time: string
): string => {
  const { discount, price, cardMask } = subscription;

  if (discount) {
    // With no card or no full price, neither amount can be announced.
    if (!(price && cardMask)) {
      return t("active.chargeUnknown", { time });
    }
    const isPending = discount.status === "pending";
    const format = isPending ? formatPlanAmount : formatPlanPrice;

    return t(isPending ? "discount.chargePending" : "discount.charge", {
      time,
      price: format(discount.price, minorUnits),
      full: formatPlanPrice(price, minorUnits),
    });
  }

  const money = subscription.nextPayment?.amount ?? price;
  if (!money) {
    return t("active.chargeUnknown", { time });
  }
  const amount = formatExactMoney(
    money.amountMinor,
    money.currencyCode,
    minorUnits
  );

  // Without a card (a tester's plan) no charge is announced.
  return cardMask
    ? t("active.charge", { time, amount })
    : t("active.noCard", { amount });
};

const buildActiveTexts = (input: ViewInput): Texts => {
  const { subscription, now, t } = input;
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const noRefunds = t("noRefunds");

  // The renewal has not arrived yet: no date in the past is promised.
  if (periodEnd.getTime() <= now.getTime()) {
    return {
      headline: {
        title: t("overdue.title"),
        body: t("overdue.body", { date: formatRuDateTime(periodEnd) }),
      },
      poolDescription: t("poolBurnsOnRenewal"),
      note: `${t("overdue.note")} ${noRefunds}`,
    };
  }

  const nextDate = subscription.nextPayment
    ? new Date(subscription.nextPayment.date)
    : periodEnd;
  const renewal = nextDate.getTime() > now.getTime() ? nextDate : periodEnd;
  const body = buildChargeText(input, formatRuTime(renewal));

  const date = formatRuDayMonth(periodEnd);

  return {
    headline: {
      title: t("active.title", { date: formatRuDayMonth(renewal) }),
      body,
    },
    poolDescription: t("poolBurns", { date }),
    note: `${t("active.note", { date })} ${noRefunds}`,
  };
};

const buildCancelledTexts = ({
  subscription,
  balance,
  currencyCode,
  minorUnits,
  t,
  tManage,
}: ViewInput): Texts => {
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const format = (amountMinor: number): string =>
    formatExactMoney(amountMinor, currencyCode, minorUnits);
  const subAmount = format(balance?.subscription.amountMinor ?? 0);
  const topupMinor = balance?.topup.amountMinor ?? 0;
  const burnText =
    topupMinor > 0
      ? tManage("banner.body", {
          subAmount,
          topupAmount: format(topupMinor),
        })
      : tManage("banner.bodyNoTopup", { subAmount });

  const { discount, currentPeriodEnd } = subscription;
  const resumeNote = discount
    ? buildDiscountResumeNote({
        discount,
        periodEnd: currentPeriodEnd,
        minorUnits,
        t: scopeDiscountTexts(t, "discount"),
      })
    : t("cancelled.note");

  return {
    headline: {
      title: t("cancelled.title", { date: formatRuDayMonth(periodEnd) }),
      body: `${t("cancelled.body", { date: formatRuDateTime(periodEnd) })} ${burnText}`,
    },
    poolDescription: t("poolBurns", { date: formatRuDayMonth(periodEnd) }),
    note: `${resumeNote} ${t("noRefunds")}`,
  };
};

const buildPastDueTexts = ({
  subscription,
  now,
  t,
  tManage,
}: ViewInput): Texts => {
  const periodEnd = new Date(subscription.currentPeriodEnd);
  const isOver = isPaidPeriodOver({ state: "past_due", periodEnd, now });
  const key = isOver ? "strip.cancelBodyEnded" : "strip.cancelBody";

  return {
    headline: null,
    poolDescription: null,
    note: `${tManage(key, { date: formatRuDateTime(periodEnd) })} ${t("noRefunds")}`,
  };
};

const TEXT_BUILDERS: Record<ManagedState, (input: ViewInput) => Texts> = {
  active: buildActiveTexts,
  cancelled: buildCancelledTexts,
  past_due: buildPastDueTexts,
};

/** Everything the page says about a subscription that can be managed. */
export const buildSubscriptionView = (input: ViewInput): SubscriptionView => {
  const { subscription, state, balance, currencyCode, minorUnits, t } = input;
  const { headline, note, poolDescription } = TEXT_BUILDERS[state](input);
  const { price } = subscription;
  const range = t("planPeriod", {
    range: formatBillingCycle(
      new Date(subscription.currentPeriodStart),
      new Date(subscription.currentPeriodEnd)
    ),
  });
  const suffix = getPriceSuffix(toBillingPeriodKey(subscription.billingPeriod));
  const priceText = price
    ? `${formatExactMoney(price.amountMinor, price.currencyCode, minorUnits)}${suffix}, `
    : "";

  return {
    headline,
    note,
    plan: {
      name: subscription.displayName ?? subscription.planCode,
      description: `${priceText}${range}`,
    },
    cardText: subscription.cardMask ?? t("noCard"),
    pool: {
      amountText: formatExactMoney(
        balance?.subscription.amountMinor ?? 0,
        currencyCode,
        minorUnits
      ),
      description: poolDescription,
    },
    discount: buildDiscountRow({
      subscription,
      isCancelled: state === "cancelled",
      minorUnits,
      now: input.now,
      t: scopeDiscountTexts(t, "discount"),
    }),
    action: state === "cancelled" ? "resume" : "cancel",
  };
};
