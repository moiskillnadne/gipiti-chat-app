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
    createWidgetOptions(cloudpayments.email)
  );
  widget.pay(scheme, options, callbacks);
};
