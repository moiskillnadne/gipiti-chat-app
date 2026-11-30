import { toMoney, toSubscriptionDto } from "@/server/api/v1/_mappers/billing";
import { toBalanceDto } from "@/server/api/v1/_mappers/me";
import type {
  PaymentIntentDto,
  PaymentIntentStatusDto,
} from "@/server/api/v1/_schemas/payment-intent";
import { buildWidgetPayload } from "@/server/modules/payments/build-widget-payload";
import type { PaymentIntentView } from "@/server/modules/payments/create-payment-intent";
import type { PaymentIntentStatus } from "@/server/modules/payments/get-payment-intent-status";
import { PAYMENT_PROVIDER } from "@/server/modules/payments/payment-intent-policy";

type PaymentIntentDtoInput = {
  view: PaymentIntentView;
  /** From the server's CloudPayments configuration. */
  publicId: string;
  /** The widget text of a top-up (translated); a subscription uses its plan's name. */
  topupDescription: string;
};

/**
 * The intent as the client pays it. `cloudpayments` is rebuilt from the row on
 * every call, so a replay answers exactly as the first request did.
 */
export const toPaymentIntentDto = ({
  view,
  publicId,
  topupDescription,
}: PaymentIntentDtoInput): PaymentIntentDto => {
  const { intent, plan, email, minorUnits } = view;
  const description =
    intent.kind === "subscription"
      ? (plan?.displayName ?? plan?.code ?? "")
      : topupDescription;

  return {
    id: intent.id,
    kind: intent.kind,
    status: intent.status,
    amount: toMoney(intent.amount, intent.currencyCode),
    planCode: plan?.code ?? null,
    expiresAt: intent.expiresAt.toISOString(),
    provider: PAYMENT_PROVIDER,
    cloudpayments: buildWidgetPayload({
      publicId,
      userId: intent.userId,
      email,
      sessionId: intent.sessionId,
      kind: intent.kind,
      description,
      amountMinor: intent.amount,
      currencyCode: intent.currencyCode,
      minorUnits,
      plan,
    }),
  };
};

export const toPaymentIntentStatusDto = ({
  intent,
  status,
  failureCode,
  subscription,
  balance,
}: PaymentIntentStatus): PaymentIntentStatusDto => ({
  id: intent.id,
  kind: intent.kind,
  status,
  amount: toMoney(intent.amount, intent.currencyCode),
  expiresAt: intent.expiresAt.toISOString(),
  failureCode,
  subscription: subscription ? toSubscriptionDto(subscription) : null,
  balance: balance ? toBalanceDto(balance) : null,
});
