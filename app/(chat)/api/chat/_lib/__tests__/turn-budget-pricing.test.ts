import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  readGatewayModelPrice,
  stepCostUsd,
  type TurnModelPrice,
} from "@/app/(chat)/api/chat/_lib/turn-budget-pricing";

const { getGatewayCatalogMock } = vi.hoisted(() => ({
  getGatewayCatalogMock: vi.fn(),
}));

vi.mock("@/server/integrations/ai-gateway/catalog", () => ({
  getGatewayCatalog: getGatewayCatalogMock,
}));

const MODEL_ID = "anthropic/test";

const buildCatalog = (pricing: Record<string, unknown> = {}) =>
  new Map([
    [
      MODEL_ID,
      {
        id: MODEL_ID,
        maxOutputTokens: 128_000,
        pricing: {
          inputUsdPerToken: 0.000_004,
          outputUsdPerToken: 0.000_02,
          inputCacheReadUsdPerToken: 0.000_000_4,
          inputCacheWriteUsdPerToken: 0.000_005,
          inputCacheWriteTiers: [],
          inputTiers: [],
          outputTiers: [{ minTokens: 200_000, usdPerToken: 0.000_03 }],
          variesByProvider: false,
          webSearchUsdPerCall: null,
          ...pricing,
        },
      },
    ],
  ]);

const PRICE: TurnModelPrice = {
  inputUsdPerToken: 0.000_004,
  outputUsdPerToken: 0.000_02,
  maxOutputUsdPerToken: 0.000_03,
  cacheWritePremiumUsdPerToken: 0.000_004_6,
  cacheReadDiscountUsdPerToken: 0.000_003_6,
  maxOutputTokens: 128_000,
};

const usage = {
  inputTokens: 1000,
  inputTokenDetails: {
    noCacheTokens: 1000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  outputTokens: 100,
  outputTokenDetails: { textTokens: 100, reasoningTokens: 0 },
  totalTokens: 1100,
};

describe("readGatewayModelPrice", () => {
  beforeEach(() => {
    getGatewayCatalogMock.mockReset();
  });

  it("reads the headline and highest prices, the premium and the maximum", async () => {
    getGatewayCatalogMock.mockResolvedValue(buildCatalog());

    const price = await readGatewayModelPrice(MODEL_ID);

    expect(price).toEqual({
      ...PRICE,
      cacheWritePremiumUsdPerToken: expect.closeTo(0.000_004_6, 12),
      cacheReadDiscountUsdPerToken: expect.closeTo(0.000_003_6, 12),
    });
  });

  it("takes the input price for an absent cache price", async () => {
    getGatewayCatalogMock.mockResolvedValue(
      buildCatalog({
        inputCacheReadUsdPerToken: null,
        inputCacheWriteUsdPerToken: null,
      })
    );

    const price = await readGatewayModelPrice(MODEL_ID);

    expect(price?.cacheWritePremiumUsdPerToken).toBe(0);
    expect(price?.cacheReadDiscountUsdPerToken).toBe(0);
  });

  it.each([
    ["there is no catalog", null],
    ["the model is not in it", new Map()],
    ["the model has no price", buildCatalog({ outputUsdPerToken: null })],
  ])("is null when %s", async (_name, catalog) => {
    getGatewayCatalogMock.mockResolvedValue(catalog);

    expect(await readGatewayModelPrice(MODEL_ID)).toBeNull();
  });
});

describe("stepCostUsd", () => {
  it("takes the gateway's cost", () => {
    const step = {
      usage,
      providerMetadata: { gateway: { cost: "0.25" } },
    };

    expect(stepCostUsd(step, PRICE)).toBe(0.25);
  });

  it("prices the tokens at the headline prices without one", () => {
    expect(stepCostUsd({ usage }, PRICE)).toBeCloseTo(0.006, 12);
  });

  it("is zero without a cost or a price", () => {
    expect(stepCostUsd({ usage }, null)).toBe(0);
  });
});
