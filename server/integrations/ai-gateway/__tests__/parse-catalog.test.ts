import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseGatewayCatalog } from "@/server/integrations/ai-gateway/parse-catalog";

import {
  IMAGE_ENTRY,
  PLAIN_ENTRY,
  rawCatalogBody,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
  VARIES_BY_PROVIDER_ENTRY,
} from "./catalog-fixtures";

beforeEach(() => {
  vi.spyOn(console, "warn").mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseGatewayCatalog", () => {
  it("turns the string prices into numbers per token", () => {
    // Act
    const [entry] = parseGatewayCatalog(rawCatalogBody([PLAIN_ENTRY]));

    // Assert
    expect(entry).toEqual({
      id: "anthropic/claude-sonnet-5.5",
      name: "Claude Sonnet 5.5",
      ownedBy: "anthropic",
      contextWindowTokens: 1_000_000,
      maxOutputTokens: 64_000,
      supportedParameters: [
        "max_tokens",
        "tools",
        "reasoning",
        "include_reasoning",
      ],
      reasoningOptions: [
        { type: "effort", values: ["low", "medium", "high", "xhigh", "max"] },
      ],
      pricing: {
        inputUsdPerToken: 0.000_002,
        outputUsdPerToken: 0.000_01,
        inputCacheReadUsdPerToken: 0.000_000_1,
        inputCacheWriteUsdPerToken: 0.000_002_5,
        inputCacheWriteTiers: [],
        inputTiers: [],
        outputTiers: [],
        variesByProvider: false,
        webSearchUsdPerCall: 0.01,
      },
    });
  });

  it.each([
    ["a missing price", undefined],
    ["an unparsable price", "free"],
    ["a zero price", "0"],
    ["a negative price", "-5"],
    ["a non-string price", 10],
  ])("gives a null web search price for %s", (_label, webSearch) => {
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([
        {
          ...PLAIN_ENTRY,
          pricing: { ...PLAIN_ENTRY.pricing, web_search: webSearch },
        },
      ])
    );

    expect(entry.pricing.webSearchUsdPerCall).toBeNull();
  });

  it.each([
    ["missing", undefined],
    ["zero", 0],
    ["negative", -5],
    ["not an integer", 1.5],
    ["a string", "1000000"],
    ["null", null],
  ])(
    "gives null limits for a %s value and keeps the entry",
    (_label, value) => {
      // Act
      const [entry] = parseGatewayCatalog(
        rawCatalogBody([
          { ...PLAIN_ENTRY, context_window: value, max_tokens: value },
        ])
      );

      // Assert
      expect(entry.id).toBe(PLAIN_ENTRY.id);
      expect(entry.contextWindowTokens).toBeNull();
      expect(entry.maxOutputTokens).toBeNull();
      expect(entry.pricing.inputUsdPerToken).toBe(0.000_002);
    }
  );

  it("reads toggle and budget reasoning options", () => {
    // Act
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([
        {
          ...PLAIN_ENTRY,
          reasoning_options: [
            { type: "toggle" },
            { type: "budget_tokens", min: 1024, max: 32_000 },
            { type: "budget_tokens" },
          ],
        },
      ])
    );

    // Assert
    expect(entry.reasoningOptions).toEqual([
      { type: "toggle" },
      { type: "budget_tokens", min: 1024, max: 32_000 },
      { type: "budget_tokens" },
    ]);
  });

  it("states no reasoning data for an entry without it", () => {
    // Act
    const [entry] = parseGatewayCatalog(rawCatalogBody([TIERED_ENTRY]));

    // Assert
    expect(entry.supportedParameters).toEqual([]);
    expect(entry.reasoningOptions).toEqual([]);
  });

  it("cleans bad reasoning shapes and keeps the model", () => {
    // Act
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([
        {
          ...PLAIN_ENTRY,
          supported_parameters: ["tools", 5, null, "reasoning"],
          reasoning_options: [
            "effort",
            null,
            { values: ["low"] },
            { type: "" },
            { type: "effort", values: [1, 2] },
            { type: "budget_tokens", min: -1, max: 1.5 },
            { type: "toggle", extra: true, nested: { a: 1 } },
          ],
        },
      ])
    );

    // Assert
    expect(entry.id).toBe(PLAIN_ENTRY.id);
    expect(entry.pricing.inputUsdPerToken).toBe(0.000_002);
    expect(entry.supportedParameters).toEqual(["tools", "reasoning"]);
    expect(entry.reasoningOptions).toEqual([
      { type: "effort" },
      { type: "budget_tokens" },
      { type: "toggle" },
    ]);
  });

  it.each([
    ["a string", "reasoning"],
    ["an object", { a: 1 }],
    ["null", null],
  ])("gives empty lists when both fields are %s", (_label, value) => {
    // Act
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([
        {
          ...PLAIN_ENTRY,
          supported_parameters: value,
          reasoning_options: value,
        },
      ])
    );

    // Assert
    expect(entry.id).toBe(PLAIN_ENTRY.id);
    expect(entry.supportedParameters).toEqual([]);
    expect(entry.reasoningOptions).toEqual([]);
  });

  it("reads the token-count tiers", () => {
    // Act
    const [entry] = parseGatewayCatalog(rawCatalogBody([TIERED_ENTRY]));

    // Assert
    expect(entry.pricing.inputTiers).toEqual([
      { minTokens: 0, usdPerToken: 0.000_002 },
      { minTokens: 200_001, usdPerToken: 0.000_004 },
    ]);
    expect(entry.pricing.outputTiers).toEqual([
      { minTokens: 0, usdPerToken: 0.000_006 },
      { minTokens: 200_001, usdPerToken: 0.000_012 },
    ]);
  });

  it("flags a price that varies by provider", () => {
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([VARIES_BY_PROVIDER_ENTRY])
    );

    expect(entry.pricing.variesByProvider).toBe(true);
  });

  it("keeps a language model without a price, with null prices", () => {
    const [entry] = parseGatewayCatalog(rawCatalogBody([UNPRICED_ENTRY]));

    expect(entry.pricing.inputUsdPerToken).toBeNull();
    expect(entry.pricing.outputUsdPerToken).toBeNull();
  });

  it("drops models of other types and entries that do not fit", () => {
    // Act
    const entries = parseGatewayCatalog(
      rawCatalogBody([IMAGE_ENTRY, { nonsense: true }, null, PLAIN_ENTRY])
    );

    // Assert
    expect(entries.map((entry) => entry.id)).toEqual([PLAIN_ENTRY.id]);
  });

  it("treats a price that is not a plain decimal string as absent", () => {
    const [entry] = parseGatewayCatalog(
      rawCatalogBody([
        {
          ...PLAIN_ENTRY,
          pricing: { input: "free", output: -1, input_cache_read: "" },
        },
      ])
    );

    expect(entry.pricing).toMatchObject({
      inputUsdPerToken: null,
      outputUsdPerToken: null,
      inputCacheReadUsdPerToken: null,
    });
  });

  it("refuses a body that is not a catalog or has no language model", () => {
    expect(() => parseGatewayCatalog({ models: [] })).toThrow();
    expect(() => parseGatewayCatalog(rawCatalogBody([IMAGE_ENTRY]))).toThrow();
  });
});

describe("parseGatewayCatalog, strict prices", () => {
  const withPricing = (pricing: object) =>
    rawCatalogBody([{ ...PLAIN_ENTRY, pricing }]);

  it.each([
    ["a tier whose cost is not a price", [{ cost: "free", min: 0 }]],
    ["a list that is not an array", { cost: "0.1" }],
    ["a tier that is not an object", ["0.000002"]],
    ["a null tiers field", null],
    [
      "one bad tier among good ones",
      [
        { cost: "0.000002", min: 0 },
        { cost: "oops", min: 100 },
      ],
    ],
  ])("gives a model no price when its input tiers hold %s", (_name, tiers) => {
    // Act
    const [entry] = parseGatewayCatalog(
      withPricing({ input: "0.000002", output: "0.00001", input_tiers: tiers })
    );

    // Assert
    expect(entry.pricing.inputUsdPerToken).toBeNull();
    expect(entry.pricing.outputUsdPerToken).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      "[ai-gateway] catalog entry with unreadable price tiers",
      { modelId: PLAIN_ENTRY.id }
    );
  });

  it("applies the same rule to the output tiers", () => {
    const [entry] = parseGatewayCatalog(
      withPricing({
        input: "0.000002",
        output: "0.00001",
        output_tiers: [{ cost: "x" }],
      })
    );

    expect(entry.pricing.outputUsdPerToken).toBeNull();
  });

  it("does not mind an absent tiers field", () => {
    const [entry] = parseGatewayCatalog(
      withPricing({ input: "0.000002", output: "0.00001" })
    );

    expect(entry.pricing.inputUsdPerToken).toBe(0.000_002);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each([
    ["input", { input: "0", output: "0.00001" }],
    ["output", { input: "0.000002", output: "0" }],
  ])("gives a model no price when its %s price is zero", (_name, pricing) => {
    // Act
    const [entry] = parseGatewayCatalog(withPricing(pricing));

    // Assert
    expect(entry.pricing.inputUsdPerToken).toBeNull();
    expect(entry.pricing.outputUsdPerToken).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      "[ai-gateway] catalog entry with a non-positive price",
      { modelId: PLAIN_ENTRY.id }
    );
  });

  it("reads the cache-write price and its tiers; a zero or missing one is null", () => {
    // Act
    const [tiered] = parseGatewayCatalog(
      withPricing({
        input: "0.000003",
        output: "0.000015",
        input_cache_write: "0.00000375",
        input_cache_write_tiers: [
          { cost: "0.00000375", min: 0 },
          { cost: "0.0000075", min: 200_001 },
        ],
      })
    );
    const [zero] = parseGatewayCatalog(
      withPricing({
        input: "0.000003",
        output: "0.000015",
        input_cache_write: "0",
      })
    );
    const [absent] = parseGatewayCatalog(
      withPricing({ input: "0.000003", output: "0.000015" })
    );

    // Assert
    expect(tiered.pricing.inputCacheWriteUsdPerToken).toBe(0.000_003_75);
    expect(tiered.pricing.inputCacheWriteTiers).toEqual([
      { minTokens: 0, usdPerToken: 0.000_003_75 },
      { minTokens: 200_001, usdPerToken: 0.000_007_5 },
    ]);
    expect(zero.pricing.inputCacheWriteUsdPerToken).toBeNull();
    expect(absent.pricing.inputCacheWriteUsdPerToken).toBeNull();
    expect(absent.pricing.inputCacheWriteTiers).toEqual([]);
  });

  it("keeps the model, with no write tiers, and warns when the write tiers are unreadable", () => {
    // Act
    const [entry] = parseGatewayCatalog(
      withPricing({
        input: "0.000002",
        output: "0.00001",
        input_cache_write: "0.0000025",
        input_cache_write_tiers: [{ cost: "abc", min: 0 }],
      })
    );

    // Assert
    expect(entry.pricing.inputUsdPerToken).toBe(0.000_002);
    expect(entry.pricing.inputCacheWriteTiers).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(
      "[ai-gateway] catalog entry with unreadable cache-write tiers",
      { modelId: PLAIN_ENTRY.id }
    );
  });

  it("allows a zero cached-read price alone", () => {
    const [entry] = parseGatewayCatalog(
      withPricing({
        input: "0.000002",
        output: "0.00001",
        input_cache_read: "0",
      })
    );

    expect(entry.pricing.inputUsdPerToken).toBe(0.000_002);
    expect(entry.pricing.inputCacheReadUsdPerToken).toBe(0);
  });
});
