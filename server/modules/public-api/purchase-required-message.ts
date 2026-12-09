import { formatCurrency } from "@/lib/billing/money";
import type { PaymentAmount } from "@/server/modules/api-keys/get-api-payment-progress";

const TOP_UP_URL = "https://gipiti.ru/subscription";

/**
 * The text of a `purchase_required` refusal, with what the account has paid
 * so far, in Russian and English (the API body has no locale). Whole rubles
 * print without ",00". Built per request, so it carries no request content.
 */
export const buildPurchaseRequiredMessage = ({
  paid,
  required,
}: {
  paid: PaymentAmount;
  required: PaymentAmount;
}): string => {
  const requiredText = formatCurrency(
    required.amountMinor,
    required.currencyCode
  );
  const paidText = formatCurrency(paid.amountMinor, paid.currencyCode);

  return [
    `Для API нужно оплатить в GIPITI от ${requiredText} за всё время`,
    `(подписка или пополнение). Оплачено: ${paidText}. Оплатить подписку или пополнить баланс: ${TOP_UP_URL}`,
    "/",
    `The API needs at least ${requiredText} paid in GIPITI in total`,
    `(subscription or top-up). Paid: ${paidText}. Pay for a subscription or top up: ${TOP_UP_URL}`,
  ].join(" ");
};
