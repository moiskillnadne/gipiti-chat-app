import { unstable_rethrow } from "next/navigation";
import { checkApiKeysFlag } from "@/app/account/_lib/check-api-keys-flag";
import type { ApiKeyListDto } from "@/client/shared/api/types";
import { formatMoney } from "@/lib/billing/format-money";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { getMinorUnits } from "@/server/modules/billing/currencies";

export type ApiCardData = {
  /** How many active keys the account holds; null when it could not be read. */
  activeKeyCount: number | null;
  /** All keys' spend this month, formatted; null when the API has none. */
  spentThisMonthText: string | null;
  /** Set when the account has not paid enough yet; the texts are formatted. */
  purchaseProgress: {
    paidText: string;
    requiredText: string;
    /** Whether a top-up is possible for this user. */
    canTopUp: boolean;
  } | null;
  /**
   * The payment threshold, formatted, while it is not met, whatever else
   * stands in the way. The account's section list reads it; the card does not.
   */
  unmetThresholdText: string | null;
};

const formatPurchaseProgress = async (
  payments: NonNullable<ApiKeyListDto["access"]["payments"]>,
  canTopUp: boolean
): Promise<{ paidText: string; requiredText: string; canTopUp: boolean }> => {
  const minorUnits = await getMinorUnits(payments.required.currencyCode);

  return {
    paidText: formatMoney(payments.paid, minorUnits),
    requiredText: formatMoney(payments.required, minorUnits),
    canTopUp,
  };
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
 * What the "API" card of the balance page needs, or `null` when the card
 * is not shown (the feature is off for this visitor). It never throws: the
 * card is an extra, and a failure here must not take the balance page down.
 */
export const loadApiCardData = async (): Promise<ApiCardData | null> => {
  if (!(await checkApiKeysFlag())) {
    return null;
  }

  try {
    const api = createServerCaller();
    const [list, me] = await Promise.all([api.me.apiKeys.list(), api.me.get()]);
    if (list.access.state === "disabled") {
      return null;
    }

    const spent = list.summary.spentThisMonth;
    const spentThisMonthText = spent
      ? formatMoney(spent, await getMinorUnits(spent.currencyCode))
      : null;

    const { payments } = list.access;
    const canTopUp = me.topup !== null;
    const hasUnmetPurchase =
      list.access.state === "purchase_required" && Boolean(payments);
    const purchaseProgress =
      hasUnmetPurchase && payments
        ? await formatPurchaseProgress(payments, canTopUp)
        : null;

    return {
      activeKeyCount: list.summary.activeCount,
      spentThisMonthText,
      purchaseProgress,
      unmetThresholdText: await formatUnmetThreshold(payments),
    };
  } catch (error) {
    // Next's own control flow (redirect, not-found, a dynamic bailout) is not a
    // failure of the card.
    unstable_rethrow(error);
    console.error("[api-keys] Could not read the keys for the API card", error);

    return {
      activeKeyCount: null,
      spentThisMonthText: null,
      purchaseProgress: null,
      unmetThresholdText: null,
    };
  }
};
