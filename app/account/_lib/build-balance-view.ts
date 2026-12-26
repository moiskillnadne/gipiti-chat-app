import type { BalanceDto } from "@/client/shared/api/types";
import {
  currencySymbol,
  type SplitMoney,
  splitMoney,
} from "@/lib/billing/money";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDayMonth } from "@/lib/utils/format-billing";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import { formatExactMoney } from "./format-exact-money";
import { buildPoolBar, type PoolKind } from "./pool-bar";

export type MoneyFigureParts = SplitMoney & { symbol: string };

export type PoolRow = {
  kind: PoolKind;
  amountMinor: number;
  label: string;
  amountText: string;
};

export type BalanceView = {
  figure: MoneyFigureParts;
  hasBar: boolean;
  pools: PoolRow[];
  /** "Messages are unavailable" at zero, or the API debt. */
  notes: string[];
};

/** States in which the subscription pool burns at the end of the period. */
const BURNING_STATES: ReadonlySet<BalanceViewState> = new Set([
  "active",
  "low",
  "cancelled",
]);

/** The balance of the account home: the figure, the two pools and notes. */
export const buildBalanceView = ({
  balance,
  currencyCode,
  minorUnits,
  state,
  periodEnd,
  now,
  t,
  tBalance,
}: {
  balance: BalanceDto | null;
  currencyCode: string;
  minorUnits: number;
  state: BalanceViewState;
  periodEnd: Date | null;
  now: Date;
  /** Scoped to the `account` namespace. */
  t: TranslateFn;
  /** Scoped to `auth.subscription.balance`. */
  tBalance: TranslateFn;
}): BalanceView => {
  const totalMinor = balance?.total.amountMinor ?? 0;
  const topupMinor = balance?.topup.amountMinor ?? 0;
  const { pools, hasBar } = buildPoolBar({
    subscriptionMinor: balance?.subscription.amountMinor ?? 0,
    topupMinor,
  });

  // A period that has ended with no renewal names no burn date.
  const isPeriodRunning =
    periodEnd !== null && periodEnd.getTime() > now.getTime();
  const subscriptionLabel =
    isPeriodRunning && BURNING_STATES.has(state)
      ? t("pool.subscriptionBurns", { date: formatRuDayMonth(periodEnd) })
      : t("pool.subscription");
  const labels: Record<PoolKind, string> = {
    subscription: subscriptionLabel,
    topup: t("pool.topup"),
  };

  const notes: string[] = [];
  if (totalMinor <= 0) {
    notes.push(tBalance("zeroNote"));
  }
  if (topupMinor < 0) {
    const amount = formatExactMoney(-topupMinor, currencyCode, minorUnits);
    notes.push(tBalance("debtNote", { amount }));
  }

  return {
    figure: {
      ...splitMoney(totalMinor, minorUnits),
      symbol: currencySymbol(currencyCode),
    },
    hasBar,
    pools: pools.map((pool) => ({
      ...pool,
      label: labels[pool.kind],
      amountText: formatExactMoney(pool.amountMinor, currencyCode, minorUnits),
    })),
    notes,
  };
};
