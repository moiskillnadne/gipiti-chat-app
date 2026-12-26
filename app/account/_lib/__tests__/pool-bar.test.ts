import { describe, expect, it } from "vitest";

import { buildPoolBar } from "@/app/account/_lib/pool-bar";

describe("buildPoolBar", () => {
  it.each([
    {
      name: "both pools",
      sub: 52_880,
      topup: 90_989,
      kinds: ["subscription", "topup"],
    },
    { name: "the top-up only", sub: 0, topup: 5000, kinds: ["topup"] },
    {
      name: "the subscription only",
      sub: 5000,
      topup: 0,
      kinds: ["subscription"],
    },
    { name: "nothing, an empty bar", sub: 0, topup: 0, kinds: [] },
  ])("draws $name", ({ sub, topup, kinds }) => {
    // Act
    const model = buildPoolBar({ subscriptionMinor: sub, topupMinor: topup });

    // Assert
    expect(model.pools.map(({ kind }) => kind)).toEqual(kinds);
    expect(model.hasBar).toBe(true);
  });

  it.each([
    { name: "API debt", sub: 0, kinds: [] },
    {
      name: "API debt beside a subscription",
      sub: 100,
      kinds: ["subscription"],
    },
  ])("draws no bar for $name", ({ sub, kinds }) => {
    // Act
    const model = buildPoolBar({ subscriptionMinor: sub, topupMinor: -1200 });

    // Assert
    expect(model.pools.map(({ kind }) => kind)).toEqual(kinds);
    expect(model.hasBar).toBe(false);
  });

  it("keeps the amounts as the proportions", () => {
    // Act
    const { pools } = buildPoolBar({
      subscriptionMinor: 52_880,
      topupMinor: 90_989,
    });

    // Assert
    expect(pools.map(({ amountMinor }) => amountMinor)).toEqual([
      52_880, 90_989,
    ]);
  });
});
