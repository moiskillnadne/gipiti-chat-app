import { formatExactMoney } from "@/app/account/_lib/format-exact-money";
import type { CardPaymentDto } from "@/client/shared/api/types";
import { formatRuDate, formatRuDayMonth } from "@/lib/utils/format-billing";

export type PaymentLabels = {
  subscription: string;
  topup: string;
  /** For a type a newer server adds. */
  other: string;
};

export type PaymentRow = {
  id: string;
  title: string;
  dateText: string;
  amountText: string;
};

const SUBSCRIPTION_TYPES: ReadonlySet<string> = new Set([
  "subscription_purchase",
  "subscription_renewal",
]);

const YEAR = /\d{4}/;

const titleOf = (type: string, labels: PaymentLabels): string => {
  if (type === "topup_purchase") {
    return labels.topup;
  }

  return SUBSCRIPTION_TYPES.has(type) ? labels.subscription : labels.other;
};

/** The year is left out for a date of the current (Moscow) year. */
const formatPaymentDate = (date: Date, now: Date): string => {
  const full = formatRuDate(date);
  const currentYear = formatRuDate(now).match(YEAR)?.[0];

  return currentYear && full.includes(currentYear)
    ? formatRuDayMonth(date)
    : full;
};

export const toPaymentRow = ({
  payment,
  minorUnits,
  labels,
  now,
}: {
  payment: CardPaymentDto;
  minorUnits: number;
  labels: PaymentLabels;
  now: Date;
}): PaymentRow => ({
  id: payment.id,
  title: titleOf(payment.type, labels),
  dateText: formatPaymentDate(new Date(payment.createdAt), now),
  amountText: formatExactMoney(
    payment.charged.amountMinor,
    payment.charged.currencyCode,
    minorUnits
  ),
});

/** Appends a further page; a payment already shown is not repeated. */
export const appendPayments = (
  shown: CardPaymentDto[],
  next: CardPaymentDto[]
): CardPaymentDto[] => {
  const shownIds = new Set(shown.map(({ id }) => id));

  return [...shown, ...next.filter(({ id }) => !shownIds.has(id))];
};
