import { describe, expect, it } from "vitest";

import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import {
  catalogOf,
  PLAIN_ENTRY,
  TIERED_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";

import { listModelPrices } from "../list-model-prices";
import { usdPerTokenToMinorPerMillion } from "../price-per-million";

describe("usdPerTokenToMinorPerMillion", () => {
  it("multiplies by a million tokens, the rate and the API markup, in minor units", () => {
    // $2 per million x 80 RUB/USD x 1.5 = 240 RUB = 24 000 kopecks
    expect(
      usdPerTokenToMinorPerMillion({
        usdPerToken: 0.000_002,
        fxRate: 80,
        minorUnits: 2,
      })
    ).toBe(24_000);
  });

  it("rounds a fraction of a minor unit up", () => {
    // $0.13 per million x 81.37 x 1.5 x 100 = 1586.715
    expect(
      usdPerTokenToMinorPerMillion({
        usdPerToken: 0.000_000_13,
        fxRate: 81.37,
        minorUnits: 2,
      })
    ).toBe(1587);
  });

  it("does not add a minor unit for float noise", () => {
    // 2 * 80 * 1.5 * 100 is 24000.000000000004 in floating point.
    expect(
      usdPerTokenToMinorPerMillion({
        usdPerToken: 0.000_002,
        fxRate: 80,
        minorUnits: 2,
      })
    ).not.toBe(24_001);
  });

  it("honours a currency without minor units", () => {
    expect(
      usdPerTokenToMinorPerMillion({
        usdPerToken: 0.000_002,
        fxRate: 150,
        minorUnits: 0,
      })
    ).toBe(450);
  });
});

describe("listModelPrices", () => {
  const catalog = catalogOf(PLAIN_ENTRY, TIERED_ENTRY);

  it("prices the base price of each model in the caller's currency", () => {
    // Act
    const list = listModelPrices({
      catalog,
      currencyCode: "RUB",
      pricing: { minorUnits: 2, fxRate: 80 },
    });

    // Assert
    expect(list.markup).toBe(API_USAGE_MARKUP);
    expect(list.currencyCode).toBe("RUB");
    const grok = list.rows.find((row) => row.model.id === "grok-4.7");
    // Base tier ($2 and $6 per million), not the long-context tier.
    expect(grok).toMatchObject({
      inputPerMillionMinor: 24_000,
      outputPerMillionMinor: 72_000,
    });
  });

  it("shows no prices for an account without a balance", () => {
    const list = listModelPrices({
      catalog,
      currencyCode: null,
      pricing: null,
    });

    expect(list.currencyCode).toBeNull();
    expect(list.rows.length).toBeGreaterThan(0);
    for (const row of list.rows) {
      expect(row.inputPerMillionMinor).toBeNull();
      expect(row.outputPerMillionMinor).toBeNull();
    }
  });

  it("shows no prices when no FX rate is cached", () => {
    const list = listModelPrices({
      catalog,
      currencyCode: "KZT",
      pricing: { minorUnits: 2, fxRate: null },
    });

    expect(list.currencyCode).toBeNull();
    expect(list.rows.every((row) => row.inputPerMillionMinor === null)).toBe(
      true
    );
  });
});
