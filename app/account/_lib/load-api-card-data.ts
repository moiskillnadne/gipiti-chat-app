import { unstable_rethrow } from "next/navigation";
import { checkApiKeysFlag } from "@/app/account/_lib/check-api-keys-flag";
import type { ApiKeyListDto } from "@/client/shared/api/types";
import { formatMoney } from "@/lib/billing/format-money";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { getMinorUnits } from "@/server/modules/billing/currencies";

export type ApiCardData = {
  /** How many active keys the account holds; null when it could not be read. */
  activeKeyCount: number | null;
  /**
   * The payment threshold, formatted, while it is not met, whatever else
   * stands in the way.
   */
  unmetThresholdText: string | null;
};

const formatUnmetThreshold = async (
  payments: ApiKeyListDto["access"]["payments"]
): Promise<string | null> => {
  if (!payments || payments.paid.amountMinor >= payments.required.amountMinor) {
    return null;
  }

  const minorUnits = await getMinorUnits(payments.required.currencyCode);

  return formatMoney(payments.required, minorUnits);
};

/**
 * What the "API-ключи" row of the account needs, or `null` when the row is not
 * shown (the feature is off for this visitor). It never throws: the row is an
 * extra, and a failure here must not take the account down.
 */
export const loadApiCardData = async (): Promise<ApiCardData | null> => {
  if (!(await checkApiKeysFlag())) {
    return null;
  }

  try {
    const list = await createServerCaller().me.apiKeys.list();
    if (list.access.state === "disabled") {
      return null;
    }

    return {
      activeKeyCount: list.summary.activeCount,
      unmetThresholdText: await formatUnmetThreshold(list.access.payments),
    };
  } catch (error) {
    // Next's own control flow (redirect, not-found, a dynamic bailout) is not a
    // failure of the row.
    unstable_rethrow(error);
    console.error("[api-keys] Could not read the keys for the account", error);

    return { activeKeyCount: null, unmetThresholdText: null };
  }
};
