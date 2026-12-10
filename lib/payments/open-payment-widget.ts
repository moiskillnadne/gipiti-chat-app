import type { CloudPaymentsWidgetDto } from "@/client/shared/api/types";
import { createWidgetOptions } from "@/lib/payments/cloudpayments-widget";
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
  /** Offer SBP, T-Pay and SberPay. One-time payments only; see `shouldOfferAlternativeMethods`. */
  hasAlternativeMethods?: boolean;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Whether SBP, T-Pay and SberPay may be shown for this payment. An allow-list
 * that fails closed: only a top-up payload (`data.kind === "topup"`, as
 * `buildWidgetPayload` in `server/modules/payments/build-widget-payload.ts`
 * builds it) gets these methods. A payload that creates a subscription, or
 * one this client does not recognise, never does, because auto-renewal needs
 * a token and it is not confirmed that these methods give one.
 */
export const shouldOfferAlternativeMethods = (
  cloudpayments: CloudPaymentsWidgetDto,
  hasAlternativeMethods: boolean
): boolean => {
  if (hasAlternativeMethods !== true) {
    return false;
  }
  const { data } = cloudpayments;
  if (!isRecord(data) || data.kind !== "topup") {
    return false;
  }
  const widgetData = data.CloudPayments;
  return !(isRecord(widgetData) && "recurrent" in widgetData);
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
      shouldOfferAlternativeMethods(cloudpayments, hasAlternativeMethods)
    )
  );
  widget.pay(scheme, options, callbacks);
};
