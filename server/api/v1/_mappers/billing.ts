import type {
  CardPaymentDto,
  ChatSpendDto,
  DiscountOfferDto,
  SpendingDaysDto,
  SpendingDto,
  SubscriptionDto,
  TransactionDto,
} from "@/server/api/v1/_schemas/billing";
import type { Money } from "@/server/api/v1/_schemas/money";
import { modelDisplayName } from "@/server/modules/billing/debit-model-name";
import { describeTransaction } from "@/server/modules/billing/describe-transaction";
import type { MonthlySpending } from "@/server/modules/billing/get-monthly-spending";
import type { MonthlySpendingDays } from "@/server/modules/billing/get-monthly-spending-days";
import type { CardPaymentPageRow } from "@/server/modules/billing/queries/list-card-payments-page";
import type { TransactionPageRow } from "@/server/modules/billing/queries/list-transactions-page";
import type { ChatSpendRow } from "@/server/modules/billing/spend";
import type { DiscountOffer } from "@/server/modules/subscription/discount/get-discount-offer";
import type { SubscriptionSummary } from "@/server/modules/subscription/get-subscription-summary";

/** Translates a model registry name key (`modelList` namespace). */
type ModelTextResolver = (key: string) => string;

const toModelName = (
  modelId: string | null,
  resolveText: ModelTextResolver
): string | null =>
  modelId === null ? null : modelDisplayName(modelId, resolveText);

export const toMoney = (amountMinor: number, currencyCode: string): Money => ({
  amountMinor,
  currencyCode,
});

/** Leaves out the owner, the balances after the change and the raw metadata. */
export const toTransactionDto = (
  row: TransactionPageRow,
  resolveText: ModelTextResolver
): TransactionDto => {
  const facts = describeTransaction(row);
  const toOptionalMoney = (amountMinor: number | null): Money | null =>
    amountMinor === null ? null : toMoney(amountMinor, row.currencyCode);

  return {
    id: row.id,
    type: row.type,
    pool: row.pool,
    amount: toMoney(row.amount, row.currencyCode),
    modelId: row.modelId,
    chatTitle: row.chatTitle,
    apiKeyName: row.apiKeyName,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    modelName: toModelName(row.modelId, resolveText),
    isSubscriptionEnd: facts.isSubscriptionEnd,
    chargedAmount: toOptionalMoney(facts.chargedMinor),
    burnedAmount: toOptionalMoney(facts.burnedMinor),
    refundedAmount: toOptionalMoney(facts.refundedMinor),
    repaidAmount: toOptionalMoney(facts.repaidMinor),
  };
};

export const toChatSpendDto = (
  row: ChatSpendRow,
  currencyCode: string,
  resolveText: ModelTextResolver
): ChatSpendDto => ({
  chatId: row.chatId,
  title: row.title,
  model: toModelName(row.modelId, resolveText),
  messages: row.messages,
  searches: row.searches,
  images: row.images,
  videos: row.videos,
  total: toMoney(row.totalMinor, currencyCode),
  lastActivityAt: row.last.toISOString(),
});

export const toSpendingDto = (
  month: string,
  spending: MonthlySpending
): SpendingDto => ({
  month,
  total: toMoney(spending.totalMinor, spending.currencyCode),
  byType: spending.byType.map((row) => ({
    type: row.type,
    amount: toMoney(row.amountMinor, spending.currencyCode),
  })),
  firstMonth: spending.firstMonth,
});

export const toSpendingDaysDto = (
  month: string,
  spending: MonthlySpendingDays,
  resolveText: ModelTextResolver
): SpendingDaysDto => ({
  month,
  days: spending.days.map((day) => ({
    date: day.date,
    items: day.items.map((item) => ({
      kind: item.kind,
      id: item.id,
      title: item.title,
      modelName: toModelName(item.modelId, resolveText),
      amount: toMoney(item.amountMinor, spending.currencyCode),
      counts: {
        messages: item.messages,
        images: item.images,
        videos: item.videos,
        searches: item.searches,
        requests: item.requests,
      },
      lastAt: item.lastAt.toISOString(),
    })),
  })),
  isTruncated: spending.isTruncated,
});

export const toCardPaymentDto = (row: CardPaymentPageRow): CardPaymentDto => ({
  id: row.id,
  type: row.type,
  charged: toMoney(row.chargedMinor, row.currencyCode),
  createdAt: row.createdAt.toISOString(),
});

const toIsoDates = (dates: Date[]): string[] =>
  dates.map((date) => date.toISOString());

const toDiscountOfferDto = (offer: DiscountOffer): DiscountOfferDto => ({
  price: toMoney(offer.discountedPriceMinor, offer.currencyCode),
  fullPrice: toMoney(offer.fullPriceMinor, offer.currencyCode),
  totalCharges: offer.totalCharges,
  chargeDates: toIsoDates(offer.chargeDates),
  fullPriceDate: offer.fullPriceDate.toISOString(),
});

const toDiscountDto = (
  discount: NonNullable<SubscriptionSummary["discount"]>
): NonNullable<SubscriptionDto["discount"]> => ({
  status: discount.status,
  price: toMoney(discount.discountedPriceMinor, discount.currencyCode),
  chargesLeft: discount.chargesLeft,
  totalCharges: discount.totalCharges,
  chargeDates: toIsoDates(discount.chargeDates),
  fullPriceDate: discount.fullPriceDate.toISOString(),
});

/** Leaves out the payment provider's ids and the card token. */
export const toSubscriptionDto = (
  summary: SubscriptionSummary,
  offer: DiscountOffer | null = null
): SubscriptionDto => ({
  planCode: summary.planCode,
  displayName: summary.displayName,
  billingPeriod: summary.billingPeriod,
  status: summary.status,
  state: summary.state,
  currentPeriodStart: summary.currentPeriodStart.toISOString(),
  currentPeriodEnd: summary.currentPeriodEnd.toISOString(),
  cancelAtPeriodEnd: summary.cancelAtPeriodEnd,
  cancelledAt: summary.cancelledAt?.toISOString() ?? null,
  price:
    summary.priceMinor === null
      ? null
      : toMoney(summary.priceMinor, summary.currencyCode),
  nextPayment: summary.nextPayment
    ? {
        date: summary.nextPayment.date.toISOString(),
        amount:
          summary.nextPayment.amountMinor === null
            ? null
            : toMoney(summary.nextPayment.amountMinor, summary.currencyCode),
      }
    : null,
  cardMask: summary.cardMask,
  discount: summary.discount ? toDiscountDto(summary.discount) : null,
  discountOffer: offer ? toDiscountOfferDto(offer) : null,
});
