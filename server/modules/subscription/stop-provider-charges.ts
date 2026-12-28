import {
  cancelSubscription as cancelProviderSubscription,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsSubscriptionStatus } from "@/server/integrations/cloudpayments/cloudpayments-types";

/** Provider statuses after which the card is never charged again. */
const NO_MORE_CHARGES_STATUSES: ReadonlySet<CloudPaymentsSubscriptionStatus> =
  new Set(["Cancelled", "Rejected", "Expired"]);

export type ProviderResult =
  | { kind: "stopped"; providerStatus: CloudPaymentsSubscriptionStatus }
  | {
      kind: "provider_refused" | "provider_not_confirmed";
      providerStatus?: CloudPaymentsSubscriptionStatus;
    }
  | { kind: "provider_error"; error: unknown };

/**
 * Cancel at the provider, then read the status: the status decides, because a
 * recurrent the provider already ended refuses the cancel call. Never throws.
 */
export const stopProviderCharges = async (
  externalSubscriptionId: string
): Promise<ProviderResult> => {
  try {
    const cancelResponse = await cancelProviderSubscription(
      externalSubscriptionId
    );
    const statusResponse = await getSubscription(externalSubscriptionId);
    const providerStatus = statusResponse.Success
      ? statusResponse.Model.Status
      : undefined;

    if (providerStatus && NO_MORE_CHARGES_STATUSES.has(providerStatus)) {
      return { kind: "stopped", providerStatus };
    }

    return {
      kind: cancelResponse.Success
        ? "provider_not_confirmed"
        : "provider_refused",
      providerStatus,
    };
  } catch (error) {
    // Nobody knows whether the provider will keep charging.
    return { kind: "provider_error", error };
  }
};
