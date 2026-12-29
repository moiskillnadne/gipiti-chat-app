import { unstable_rethrow } from "next/navigation";

import { getLatestFxRate } from "@/server/modules/billing/fx";

/**
 * The cached USD→RUB rate for the calculator. `null` (the page shows its
 * fallback prices) when there is no database configured (a fresh worktree
 * build), no rate is cached yet, or it could not be read.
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

    return null;
  }
};
