import { format } from "date-fns";

import type { TransactionDto } from "@/client/shared/api/types";
import { formatCurrency } from "@/lib/billing/money";

export type TransactionType =
  | "welcome"
  | "email_bonus"
  | "quiz_bonus"
  | "subscription_renewal"
  | "subscription_purchase"
  | "topup_purchase"
  | "usage_debit"
  | "refund"
  | "adjustment"
  | "debt_repayment";

/** One transaction prepared for display; both the phone list and the table render it. */
export type HistoryRow = {
  id: string;
  type: TransactionType;
  createdAt: string;
  dateLabel: string;
  title: string | null;
  modelId: string | null;
  amountLabel: string;
  amountClassName: string;
};

const CREDIT_BADGE_CLASS = "bg-success-soft text-success-ink";

/**
 * Red is kept for errors: spending on a request is a normal event and reads neutral, money
 * coming in reads as success, and a payment refund (money returned to the card, debited from
 * the balance) is informational. The amount's «+»/«-» sign carries direction without colour.
 */
export const BADGE_CLASS_BY_TYPE: Record<TransactionType, string> = {
  welcome: CREDIT_BADGE_CLASS,
  email_bonus: CREDIT_BADGE_CLASS,
  quiz_bonus: CREDIT_BADGE_CLASS,
  subscription_renewal: CREDIT_BADGE_CLASS,
  subscription_purchase: CREDIT_BADGE_CLASS,
  topup_purchase: CREDIT_BADGE_CLASS,
  usage_debit: "bg-paper-2 text-ink-2",
  refund: "bg-info-soft text-info-ink",
  adjustment: "",
  debt_repayment: "bg-info-soft text-info-ink",
};

/** What the badge falls back to for a type a newer server may send. */
const FALLBACK_TYPE: TransactionType = "adjustment";

const toKnownType = (type: string): TransactionType =>
  Object.hasOwn(BADGE_CLASS_BY_TYPE, type)
    ? (type as TransactionType)
    : FALLBACK_TYPE;

// U+2212: typographic minus, matches the width of «+» and screen readers say «minus»
const MINUS_SIGN = "\u2212";

const CREDIT_AMOUNT_CLASS = "text-success-ink";
const DEBIT_AMOUNT_CLASS = "text-ink";

/**
 * The title of a row. A row made through a key reads «API · name» (or «API»
 * when the key has no name or is gone); a chat row has its chat title, then
 * its description.
 */
export const getRowTitle = (
  transaction: TransactionDto,
  isApiFilter: boolean,
  apiLabel: string
): string | null => {
  if (transaction.apiKeyName) {
    return `${apiLabel} · ${transaction.apiKeyName}`;
  }
  if (isApiFilter) {
    return apiLabel;
  }

  return transaction.chatTitle || transaction.description || null;
};

export const toHistoryRow = (
  transaction: TransactionDto,
  isApiFilter = false,
  apiLabel = "API"
): HistoryRow => {
  const { amountMinor, currencyCode } = transaction.amount;
  const isCredit = amountMinor > 0;
  const isDebit = amountMinor < 0;
  // A zero amount moved no money, so it carries no sign and reads neutral
  const sign = isCredit ? "+" : isDebit ? MINUS_SIGN : "";
  const formattedAmount = formatCurrency(Math.abs(amountMinor), currencyCode);

  return {
    id: transaction.id,
    type: toKnownType(transaction.type),
    createdAt: transaction.createdAt,
    dateLabel: format(new Date(transaction.createdAt), "MMM d, yyyy HH:mm"),
    title: getRowTitle(transaction, isApiFilter, apiLabel),
    modelId: transaction.modelId,
    amountLabel: `${sign}${formattedAmount}`,
    amountClassName: isCredit ? CREDIT_AMOUNT_CLASS : DEBIT_AMOUNT_CLASS,
  };
};
