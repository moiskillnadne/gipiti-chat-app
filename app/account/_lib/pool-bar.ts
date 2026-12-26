export type PoolKind = "subscription" | "topup";

export type Pool = { kind: PoolKind; amountMinor: number };

export type PoolBarModel = {
  /** The pools that hold money, which are also the legend rows. */
  pools: Pool[];
  /** False in API debt: a debt has no proportion to draw. */
  hasBar: boolean;
};

/** The two-colour bar and its legend: only a pool with money has a part. */
export const buildPoolBar = ({
  subscriptionMinor,
  topupMinor,
}: {
  subscriptionMinor: number;
  topupMinor: number;
}): PoolBarModel => {
  const allPools: Pool[] = [
    { kind: "subscription", amountMinor: subscriptionMinor },
    { kind: "topup", amountMinor: topupMinor },
  ];

  return {
    pools: allPools.filter(({ amountMinor }) => amountMinor > 0),
    // The top-up pool is negative only as API debt.
    hasBar: topupMinor >= 0,
  };
};
