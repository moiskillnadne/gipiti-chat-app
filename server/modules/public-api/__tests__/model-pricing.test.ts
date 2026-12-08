import { describe, expect, it } from "vitest";

import {
  catalogOf,
  PLAIN_ENTRY,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
  VARIES_BY_PROVIDER_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";

import { getModelPricing } from "../model-pricing";

const pricingOf = (entry: { id: string; pricing?: object }) => {
  const catalogEntry = catalogOf(entry).get(entry.id);
  if (!catalogEntry) {
    throw new Error("fixture missing");
  }

  return getModelPricing(catalogEntry);
};

describe("getModelPricing", () => {
  it("reads a plain model's prices, the maximum being the base price", () => {
    expect(pricingOf(PLAIN_ENTRY)).toEqual({
      inputUsdPerToken: 0.000_002,
      outputUsdPerToken: 0.000_01,
      cachedInputUsdPerToken: 0.000_000_1,
      maxInputUsdPerToken: 0.000_002,
      maxOutputUsdPerToken: 0.000_01,
    });
  });

  it("takes the highest tier for the maximum and keeps the base price", () => {
    expect(pricingOf(TIERED_ENTRY)).toEqual({
      inputUsdPerToken: 0.000_002,
      outputUsdPerToken: 0.000_006,
      cachedInputUsdPerToken: 0.000_000_5,
      maxInputUsdPerToken: 0.000_004,
      maxOutputUsdPerToken: 0.000_012,
    });
  });

  it("prices a model whose price varies by provider at the catalog's headline price", () => {
    expect(pricingOf(VARIES_BY_PROVIDER_ENTRY)).toMatchObject({
      inputUsdPerToken: 0.000_000_13,
      outputUsdPerToken: 0.000_000_26,
    });
  });

  it("has no cached-input price when the catalog states none", () => {
    expect(
      pricingOf({
        ...PLAIN_ENTRY,
        pricing: { input: "0.000001", output: "0.000002" },
      })?.cachedInputUsdPerToken
    ).toBeNull();
  });

  it("is null without a price: an unpriced model is never served", () => {
    expect(pricingOf(UNPRICED_ENTRY)).toBeNull();
    expect(
      pricingOf({ ...PLAIN_ENTRY, pricing: { input: "0.000001" } })
    ).toBeNull();
  });
});
