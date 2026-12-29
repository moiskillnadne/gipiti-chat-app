import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { unstable_rethrow } from "next/navigation";

import { getLatestFxRate } from "@/server/modules/billing/fx";

/**
 * The cached USD→RUB rate for the calculator. `null` (the page shows its
 * fallback prices) when there is no database configured, no rate is cached
 * yet, or it could not be read while building (a fresh worktree build).
 *
 * A failed read while the built site is revalidating throws: Next then keeps
 * serving the last good page and tries again on a later request, instead of
 * caching the fallback prices for an hour.
 */
export const loadUsdRubRate = async (): Promise<number | null> => {
  if (!process.env.POSTGRES_URL) {
    return null;
  }

  try {
    return await getLatestFxRate("RUB");
  } catch (error) {
    unstable_rethrow(error);
    console.error("[landing-v2] Could not read the exchange rate", error);

    const isRevalidating =
      process.env.NODE_ENV === "production" &&
      process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD;
    if (isRevalidating) {
      throw error;
    }

    return null;
  }
};
