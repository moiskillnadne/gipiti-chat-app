import { describe, expect, it } from "vitest";

import {
  catalogOf,
  PLAIN_ENTRY,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
  VARIES_BY_PROVIDER_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";

import {
  getModelPricing,
  VARIES_BY_PROVIDER_ESTIMATE_FACTOR,
} from "../model-pricing";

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
      // The cache write (1.25x) is dearer than the plain input price.
      maxInputUsdPerToken: 0.000_002_5,
      maxOutputUsdPerToken: 0.000_01,
      variesByProvider: false,
      webSearchUsdPerCall: 0.01,
    });
  });

  it("raises the maximum to the highest cache-write price, tiers included", () => {
    // Arrange
    const entry = {
      id: "anthropic/claude-sonnet-4.5",
      object: "model",
      type: "language",
      pricing: {
        input: "0.000003",
        output: "0.000015",
        input_cache_write: "0.00000375",
        input_cache_write_tiers: [
          { cost: "0.00000375", min: 0, max: 200_001 },
          { cost: "0.0000075", min: 200_001 },
        ],
      },
    };

    // Act
    const pricing = pricingOf(entry);

    // Assert
    expect(pricing?.maxInputUsdPerToken).toBe(0.000_007_5);
    expect(pricing?.inputUsdPerToken).toBe(0.000_003);
  });

  it("leaves the maximum alone when there is no cache-write price", () => {
    expect(pricingOf(VARIES_BY_PROVIDER_ENTRY)?.maxInputUsdPerToken).toBe(
      0.000_000_13 * VARIES_BY_PROVIDER_ESTIMATE_FACTOR
    );
  });

  it("takes the highest tier for the maximum and keeps the base price", () => {
    expect(pricingOf(TIERED_ENTRY)).toEqual({
      inputUsdPerToken: 0.000_002,
      outputUsdPerToken: 0.000_006,
      cachedInputUsdPerToken: 0.000_000_5,
      maxInputUsdPerToken: 0.000_004,
      maxOutputUsdPerToken: 0.000_012,
      variesByProvider: false,
      webSearchUsdPerCall: null,
    });
  });

  it("keeps the headline price for display and doubles the estimate when the price varies by provider", () => {
    expect(pricingOf(VARIES_BY_PROVIDER_ENTRY)).toMatchObject({
      inputUsdPerToken: 0.000_000_13,
      outputUsdPerToken: 0.000_000_26,
      maxInputUsdPerToken: 0.000_000_13 * VARIES_BY_PROVIDER_ESTIMATE_FACTOR,
      maxOutputUsdPerToken: 0.000_000_26 * VARIES_BY_PROVIDER_ESTIMATE_FACTOR,
      variesByProvider: true,
    });
  });

  it("applies the factor to the highest tier when a varying model also has tiers", () => {
    expect(
      pricingOf({
        ...TIERED_ENTRY,
        pricing: { ...TIERED_ENTRY.pricing, varies_by_provider: true },
      })
    ).toMatchObject({
      maxInputUsdPerToken: 0.000_004 * VARIES_BY_PROVIDER_ESTIMATE_FACTOR,
      maxOutputUsdPerToken: 0.000_012 * VARIES_BY_PROVIDER_ESTIMATE_FACTOR,
    });
  });

  it("doubles the web search price for the estimate when the price varies by provider", () => {
    expect(
      pricingOf({
        ...PLAIN_ENTRY,
        pricing: { ...PLAIN_ENTRY.pricing, varies_by_provider: true },
      })?.webSearchUsdPerCall
    ).toBe(0.01 * VARIES_BY_PROVIDER_ESTIMATE_FACTOR);
  });

  it("never lists a model whose price is zero, in or out", () => {
    expect(
      pricingOf({ ...PLAIN_ENTRY, pricing: { input: "0", output: "0.00001" } })
    ).toBeNull();
    expect(
      pricingOf({ ...PLAIN_ENTRY, pricing: { input: "0.00001", output: "0" } })
    ).toBeNull();
  });

  it("never lists a model whose tiers could not be read", () => {
    expect(
      pricingOf({
        ...PLAIN_ENTRY,
        pricing: {
          input: "0.000002",
          output: "0.00001",
          input_tiers: [{ cost: "bad" }],
        },
      })
    ).toBeNull();
  });

  it("allows a zero cached-read price alone", () => {
    expect(
      pricingOf({
        ...PLAIN_ENTRY,
        pricing: {
          input: "0.000001",
          output: "0.000002",
          input_cache_read: "0",
        },
      })?.cachedInputUsdPerToken
    ).toBe(0);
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
