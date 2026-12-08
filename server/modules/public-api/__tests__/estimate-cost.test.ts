import { describe, expect, it } from "vitest";

import {
  affordableOutputTokens,
  DEFAULT_MAX_OUTPUT_TOKENS,
  detectShape,
  estimateInputTokens,
  estimateRequestCost,
  MIN_OUTPUT_TOKENS,
  resolveOutputCap,
  TOKENS_PER_DATA_URL,
} from "@/server/modules/public-api/estimate-cost";
import type { ModelPricing } from "@/server/modules/public-api/model-pricing";

const PRICING: ModelPricing = {
  inputUsdPerToken: 0.000_001,
  outputUsdPerToken: 0.000_005,
  cachedInputUsdPerToken: null,
  maxInputUsdPerToken: 0.000_002,
  maxOutputUsdPerToken: 0.000_01,
  variesByProvider: false,
};

const okEstimate = (
  body: Record<string, unknown>,
  shape: "chat" | "responses" = "chat"
) => {
  const result = estimateRequestCost({ body, shape, pricing: PRICING });
  if (result.kind !== "ok") {
    throw new Error(`expected ok, got ${result.message}`);
  }

  return result.estimate;
};

describe("estimateInputTokens", () => {
  it("is the UTF-8 size of the body over 3, rounded up", () => {
    // Arrange
    const body = {
      model: "m",
      messages: [{ role: "user", content: "привет" }],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(body)).length;

    // Act + Assert
    expect(estimateInputTokens(body)).toBe(Math.ceil(bytes / 3));
  });

  it("counts a data URL as a flat amount, not by its base64 length", () => {
    // Arrange
    const small = { c: [{ url: `data:image/png;base64,${"A".repeat(10)}` }] };
    const huge = {
      c: [{ url: `data:image/png;base64,${"A".repeat(1_000_000)}` }],
    };

    // Act + Assert
    expect(estimateInputTokens(huge)).toBe(estimateInputTokens(small));
    expect(estimateInputTokens(huge)).toBeGreaterThanOrEqual(
      TOKENS_PER_DATA_URL
    );
  });

  it("counts every data URL separately", () => {
    // Arrange
    const url = "data:image/png;base64,AAAA";

    // Act
    const one = estimateInputTokens({ a: url });
    const two = estimateInputTokens({ a: url, b: url });

    // Assert
    expect(two - one).toBeGreaterThanOrEqual(TOKENS_PER_DATA_URL);
  });

  it("does not take ordinary text that mentions data: for a data URL", () => {
    // Act
    const tokens = estimateInputTokens({ text: "the data: field" });

    // Assert
    expect(tokens).toBeLessThan(TOKENS_PER_DATA_URL);
  });
});

describe("detectShape", () => {
  it("uses the only allowed shape", () => {
    expect(detectShape({ input: "x" }, ["chat"])).toBe("chat");
    expect(detectShape({ messages: [] }, ["responses"])).toBe("responses");
  });

  it("tells the shape of a body on a route that allows both", () => {
    expect(detectShape({ input: "x" }, ["chat", "responses"])).toBe(
      "responses"
    );
    expect(
      detectShape({ messages: [], input: "x" }, ["chat", "responses"])
    ).toBe("chat");
    expect(detectShape({ messages: [] }, ["chat", "responses"])).toBe("chat");
  });
});

describe("estimateRequestCost", () => {
  it("prices the requested cap and the minimum at the highest prices", () => {
    // Arrange
    const body = { model: "m", messages: [], max_tokens: 1000 };

    // Act
    const estimate = okEstimate(body);

    // Assert
    const inputUsd = estimate.inputTokens * PRICING.maxInputUsdPerToken;
    expect(estimate.requestedOutputTokens).toBe(1000);
    expect(estimate.wantedUsd).toBeCloseTo(inputUsd + 1000 * 0.000_01, 12);
    expect(estimate.minimumUsd).toBeCloseTo(
      inputUsd + MIN_OUTPUT_TOKENS * 0.000_01,
      12
    );
  });

  it("uses the default cap when the client gave none", () => {
    // Act
    const estimate = okEstimate({ model: "m", messages: [] });

    // Assert
    expect(estimate.requestedOutputTokens).toBeNull();
    expect(estimate.wantedUsd).toBeCloseTo(
      estimate.inputTokens * PRICING.maxInputUsdPerToken +
        DEFAULT_MAX_OUTPUT_TOKENS * 0.000_01,
      12
    );
  });

  it("prefers the lowest of max_completion_tokens and max_tokens", () => {
    // Act
    const estimate = okEstimate({
      max_completion_tokens: 500,
      max_tokens: 300,
    });

    // Assert
    expect(estimate.requestedOutputTokens).toBe(300);
  });

  it("reads max_output_tokens for the Responses shape", () => {
    // Act
    const estimate = okEstimate(
      { input: "x", max_output_tokens: 700 },
      "responses"
    );

    // Assert
    expect(estimate.requestedOutputTokens).toBe(700);
  });

  it("multiplies the output side by n", () => {
    // Arrange
    const single = okEstimate({ max_tokens: 1000 });

    // Act
    const triple = okEstimate({ max_tokens: 1000, n: 3 });

    // Assert
    const singleOutputUsd =
      single.wantedUsd - single.inputTokens * PRICING.maxInputUsdPerToken;
    const tripleOutputUsd =
      triple.wantedUsd - triple.inputTokens * PRICING.maxInputUsdPerToken;
    expect(triple.choiceCount).toBe(3);
    expect(tripleOutputUsd).toBeCloseTo(3 * singleOutputUsd, 12);
  });

  it.each([0, -5, 1.5, "100", Number.NaN])("refuses max_tokens %s", (value) => {
    // Act
    const result = estimateRequestCost({
      body: { max_tokens: value },
      shape: "chat",
      pricing: PRICING,
    });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "max_tokens" });
  });

  it.each([0, 9, 2.5, "2"])("refuses n = %s", (value) => {
    // Act
    const result = estimateRequestCost({
      body: { n: value },
      shape: "chat",
      pricing: PRICING,
    });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "n" });
  });

  it("ignores n on the Responses shape", () => {
    expect(okEstimate({ input: "x", n: 99 }, "responses").choiceCount).toBe(1);
  });
});

describe("affordableOutputTokens and resolveOutputCap", () => {
  const estimate = okEstimate({ max_tokens: 4000 });
  const inputUsd = estimate.inputTokens * PRICING.maxInputUsdPerToken;

  it("is what the budget pays for after the input", () => {
    // Act
    const tokens = affordableOutputTokens({
      budgetUsd: inputUsd + 1000 * 0.000_01,
      estimate,
      pricing: PRICING,
    });

    // Assert
    expect(tokens).toBe(1000);
  });

  it("is zero, never negative, when the budget does not cover the input", () => {
    expect(
      affordableOutputTokens({
        budgetUsd: inputUsd / 2,
        estimate,
        pricing: PRICING,
      })
    ).toBe(0);
  });

  it("splits the output budget across n completions", () => {
    // Arrange
    const multi = okEstimate({ max_tokens: 4000, n: 2 });

    // Act
    const tokens = affordableOutputTokens({
      budgetUsd:
        multi.inputTokens * PRICING.maxInputUsdPerToken + 1000 * 0.000_01,
      estimate: multi,
      pricing: PRICING,
    });

    // Assert
    expect(tokens).toBe(500);
  });

  it("sends the lower of the requested and the affordable cap", () => {
    expect(resolveOutputCap({ estimate, affordableTokens: 1000 })).toBe(1000);
    expect(resolveOutputCap({ estimate, affordableTokens: 90_000 })).toBe(4000);
  });

  it("sends the default cap, lowered to the budget, when none was requested", () => {
    // Arrange
    const unset = okEstimate({});

    // Act + Assert
    expect(
      resolveOutputCap({ estimate: unset, affordableTokens: 200_000 })
    ).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveOutputCap({ estimate: unset, affordableTokens: 600 })).toBe(
      600
    );
  });
});
