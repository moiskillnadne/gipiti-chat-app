import type { CloudPaymentsWidgetDto } from "@/client/shared/api/types";
import {
  type AlternativePaymentMethod,
  createWidgetOptions,
} from "@/lib/payments/cloudpayments-widget";
import type {
  CloudPaymentsPaymentOptions,
  CloudPaymentsWidget,
} from "@/server/integrations/cloudpayments/cloudpayments-types";

type WidgetCallbacks = Parameters<CloudPaymentsWidget["pay"]>[2];

type OpenPaymentWidgetInput = {
  /** `cloudpayments` of a payment intent, passed to the widget as the server built it. */
  cloudpayments: CloudPaymentsWidgetDto;
  callbacks: WidgetCallbacks;
  /** Where a redirect-based method (T-Pay, SberPay) sends the user back to. */
  returnUrl?: string;
  /** Offer SBP, T-Pay and SberPay for a top-up; see `selectAlternativeMethods`. */
  hasAlternativeMethods?: boolean;
  /** Offer SBP and T-Pay for a subscription; see `selectAlternativeMethods`. */
  hasSubscriptionAlternativeMethods?: boolean;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TOPUP_METHODS: readonly AlternativePaymentMethod[] = [
  "sbp",
  "tPay",
  "sberPay",
];

/** Never SberPay: only SBP was confirmed for auto-renewal, T-Pay is on trial. */
const SUBSCRIPTION_METHODS: readonly AlternativePaymentMethod[] = [
  "sbp",
  "tPay",
];

type AlternativeMethodSwitches = {
  isTopupEnabled: boolean;
  isSubscriptionEnabled: boolean;
};

/**
 * What the widget offers beside cards for this payment. An allow-list that
 * fails closed, reading the payload as `buildWidgetPayload`
 * (`server/modules/payments/build-widget-payload.ts`) builds it:
 * - a top-up (`data.kind === "topup"`, no recurrent block) gets SBP, T-Pay and
 *   SberPay when the top-up switch is on;
 * - a subscription (no `data.kind`, a recurrent block) gets SBP and T-Pay when
 *   the subscription switch is on, never SberPay;
 * - anything this client does not recognise gets cards only.
 */
export const selectAlternativeMethods = (
  cloudpayments: CloudPaymentsWidgetDto,
  { isTopupEnabled, isSubscriptionEnabled }: AlternativeMethodSwitches
): readonly AlternativePaymentMethod[] => {
  const { data } = cloudpayments;
  if (!isRecord(data)) {
    return [];
  }
  const widgetData = data.CloudPayments;
  const hasRecurrentKey = isRecord(widgetData) && "recurrent" in widgetData;

  if (data.kind === "topup") {
    return isTopupEnabled === true && !hasRecurrentKey ? TOPUP_METHODS : [];
  }

  const isSubscription =
    !("kind" in data) && isRecord(widgetData) && isRecord(widgetData.recurrent);

  return isSubscriptionEnabled === true && isSubscription
    ? SUBSCRIPTION_METHODS
    : [];
};

const isWidgetScheme = (scheme: string): scheme is "auth" | "charge" =>
  scheme === "auth" || scheme === "charge";

/**
 * Opens the CloudPayments widget for a payment intent. The amount, currency,
 * description, receipt and recurrence are the server's: this adds nothing
 * to them except `jsonData.returnUrl`, which is where the page recovers the
 * payment after a redirect. The widget script must already be loaded
 * (`loadCloudPaymentsScript`).
 *
 * @throws when the server named a scheme this client does not know
 */
export const openPaymentWidget = ({
  cloudpayments,
  callbacks,
  returnUrl,
  hasAlternativeMethods = false,
  hasSubscriptionAlternativeMethods = false,
}: OpenPaymentWidgetInput): void => {
  const { scheme, ...serverOptions } = cloudpayments;
  if (!isWidgetScheme(scheme)) {
    throw new Error(`Unsupported CloudPayments scheme: ${scheme}`);
  }

  // `skin` and `data` are open on the wire (a newer server may send more);
  // the widget takes them as they are.
  const options = {
    ...serverOptions,
    ...(returnUrl === undefined ? {} : { jsonData: { returnUrl } }),
  } as CloudPaymentsPaymentOptions;

  const widget = new window.cp.CloudPayments(
    createWidgetOptions(
      cloudpayments.email,
      selectAlternativeMethods(cloudpayments, {
        isTopupEnabled: hasAlternativeMethods,
        isSubscriptionEnabled: hasSubscriptionAlternativeMethods,
      })
    )
  );
  widget.pay(scheme, options, callbacks);
};
