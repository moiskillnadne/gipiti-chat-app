import { minorToMajorUnits } from "@/lib/billing/money";
import { buildReceipt } from "@/lib/payments/cloudpayments-widget";
import type { CloudPaymentsRecurrentParams } from "@/server/integrations/cloudpayments/cloudpayments-types";
import {
  WIDGET_SCHEME,
  WIDGET_SKIN,
} from "@/server/modules/payments/payment-intent-policy";
import { resolveRecurrentInterval } from "@/server/modules/subscription/recurrent-interval";

export type WidgetPlan = {
  /** `Subscription.code`; sent to the webhooks as `Data.planName`. */
  code: string;
  billingPeriod: string;
  billingPeriodCount: number;
};

export type WidgetPayloadInput = {
  publicId: string;
  /** The account the payment is for (`AccountId` in the webhooks). */
  userId: string;
  /** From the `User` row; also goes inside the receipt. */
  email: string;
  /** `PaymentIntent.session_id`; the webhooks find the intent by it. */
  sessionId: string;
  kind: "subscription" | "topup";
  /** Shown in the widget and as the receipt line. */
  description: string;
  amountMinor: number;
  currencyCode: string;
  /** Minor-unit exponent of `currencyCode`. */
  minorUnits: number;
  /** Required for a subscription, ignored for a top-up. */
  plan: WidgetPlan | null;
};

type WidgetData = {
  sessionId: string;
  planName?: string;
  kind?: "topup";
  CloudPayments: {
    CustomerReceipt: ReturnType<typeof buildReceipt>;
    recurrent?: CloudPaymentsRecurrentParams;
  };
};

export type WidgetPayload = {
  publicId: string;
  scheme: typeof WIDGET_SCHEME;
  accountId: string;
  email: string;
  description: string;
  /** In MAJOR units (999 for 999 RUB), as the widget takes it. */
  amount: number;
  currency: string;
  skin: typeof WIDGET_SKIN;
  data: WidgetData;
};

/**
 * What the CloudPayments widget is opened with for an intent, exactly as the
 * web built it in the browser: the check, pay and fail webhooks read
 * `sessionId`, `kind` and `planName` back from `data`. A subscription sends
 * no `kind`; a top-up sends `kind: "topup"` and no recurrent block. Pure: the
 * caller reads the database and the environment.
 */
export const buildWidgetPayload = ({
  publicId,
  userId,
  email,
  sessionId,
  kind,
  description,
  amountMinor,
  currencyCode,
  minorUnits,
  plan,
}: WidgetPayloadInput): WidgetPayload => {
  const amountMajor = minorToMajorUnits(amountMinor, minorUnits);
  const receipt = buildReceipt(description, amountMajor, email);

  const data: WidgetData =
    kind === "topup"
      ? {
          kind: "topup",
          sessionId,
          CloudPayments: { CustomerReceipt: receipt },
        }
      : buildSubscriptionData({ sessionId, plan, receipt });

  return {
    publicId,
    scheme: WIDGET_SCHEME,
    accountId: userId,
    email,
    description,
    amount: amountMajor,
    currency: currencyCode,
    skin: WIDGET_SKIN,
    data,
  };
};

const buildSubscriptionData = ({
  sessionId,
  plan,
  receipt,
}: {
  sessionId: string;
  plan: WidgetPlan | null;
  receipt: WidgetData["CloudPayments"]["CustomerReceipt"];
}): WidgetData => {
  if (!plan) {
    throw new Error("A subscription intent needs its plan to build the widget");
  }

  return {
    sessionId,
    planName: plan.code,
    CloudPayments: {
      CustomerReceipt: receipt,
      recurrent: {
        ...resolveRecurrentInterval(
          plan.billingPeriod,
          plan.billingPeriodCount
        ),
        customerReceipt: receipt,
      },
    },
  };
};
