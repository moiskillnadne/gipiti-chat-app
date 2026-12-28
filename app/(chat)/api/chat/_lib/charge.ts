import { chargeUsageSafe as chargeSafely } from "@/server/modules/billing/charge-usage-safe";

/** The chat's name for the charge that never throws (`charge-usage-safe.ts`). */
export const chargeUsageSafe = (
  ...args: Parameters<typeof chargeSafely>
): Promise<void> => chargeSafely(...args);
