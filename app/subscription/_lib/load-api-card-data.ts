import { unstable_rethrow } from "next/navigation";
import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { formatMoney } from "../_lib/format-money";

export type ApiCardData = {
  /** How many active keys the account holds; null when it could not be read. */
  activeKeyCount: number | null;
  /** All keys' spend this month, formatted; null when the API has none. */
  spentThisMonthText: string | null;
  /** True when keys need a subscription the account does not hold. */
  isSubscriptionRequired: boolean;
};

/**
 * What the "API" card of the balance page needs, or `null` when the card
 * is not shown (the feature is off for this visitor). It never throws: the
 * card is an extra, and a failure here must not take the balance page down.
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

    const spent = list.summary.spentThisMonth;
    const spentThisMonthText = spent
      ? formatMoney(spent, await getMinorUnits(spent.currencyCode))
      : null;

    return {
      activeKeyCount: list.summary.activeCount,
      spentThisMonthText,
      isSubscriptionRequired: list.access.state === "subscription_required",
    };
  } catch (error) {
    // Next's own control flow (redirect, not-found, a dynamic bailout) is not a
    // failure of the card.
    unstable_rethrow(error);
    console.error("[api-keys] Could not read the keys for the API card", error);

    return {
      activeKeyCount: null,
      spentThisMonthText: null,
      isSubscriptionRequired: false,
    };
  }
};
