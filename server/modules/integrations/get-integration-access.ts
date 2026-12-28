import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";
import { isFreeUserById } from "@/server/modules/subscription/is-free-user";

export type IntegrationAccess = "available" | "purchase_required" | "disabled";

/**
 * Integrations are for paying accounts: a subscription, or any card payment
 * that was not refunded. Read from the database, never from the session.
 */
export const getIntegrationAccess = async ({
  userId,
  isEnabled,
}: {
  userId: string;
  /** Whether the flag of the service (or of any service) is on for them. */
  isEnabled: boolean;
}): Promise<IntegrationAccess> => {
  if (!isEnabled) {
    return "disabled";
  }
  if (!(await isFreeUserById(userId))) {
    return "available";
  }

  return (await sumNetCardPaymentsMinor(userId)) > 0
    ? "available"
    : "purchase_required";
};
