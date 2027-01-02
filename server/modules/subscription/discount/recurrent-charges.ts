import type { UserSubscription } from "@/server/db/schema";
import type { CloudPaymentsSubscription } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { stopProviderCharges } from "@/server/modules/subscription/stop-provider-charges";

/** Whether the row still wants this recurrent to charge. */
export const isWanted = (
  row: UserSubscription | undefined,
  externalSubscriptionId: string
): row is UserSubscription =>
  row !== undefined &&
  row.status !== "cancelled" &&
  row.status !== "expired" &&
  !row.cancelAtPeriodEnd &&
  row.externalSubscriptionId === externalSubscriptionId;

/** A `PastDue` recurrent retries the card, so it counts as charging too. */
export const canStillCharge = ({
  Status,
}: Pick<CloudPaymentsSubscription, "Status">): boolean =>
  Status === "Active" || Status === "PastDue";

/** Stop a recurrent; throws when the provider did not confirm. */
export const stopRecurrent = async (
  externalSubscriptionId: string
): Promise<void> => {
  const provider = await stopProviderCharges(externalSubscriptionId);
  if (provider.kind !== "stopped") {
    throw new Error(
      `Recurrent ${externalSubscriptionId} not stopped: ${provider.kind}`
    );
  }
};
