import { describe, expect, it } from "vitest";

import { extractUsage } from "@/server/modules/public-api/extract-cost";

import {
  CHAT_ANSWER,
  CHAT_LAST_CHUNK,
  COST_USD,
  GENERATION_ID,
  RESPONSES_ANSWER,
  WEB_SEARCH_COST_USD,
  WEB_SEARCH_RESPONSES_ANSWER,
} from "./gateway-fixtures";

const COST_FIELDS = [
  "cost",
  "market_cost",
  "gateway_cost",
  "cost_details",
  "is_byok",
];

describe("extractUsage", () => {
  it.each([
    { name: "a chat answer", value: CHAT_ANSWER },
    { name: "the last chat chunk", value: CHAT_LAST_CHUNK },
    { name: "a Responses answer", value: RESPONSES_ANSWER },
    {
      name: "a Responses terminal event",
      value: { type: "response.completed", response: RESPONSES_ANSWER },
    },
  ])("reads the cost and generation id of $name", ({ value }) => {
    // Act
    const result = extractUsage(value);

    // Assert
    expect(result.costUsd).toBe(COST_USD);
    expect(result.generationId).toBe(GENERATION_ID);
    expect(result.hasChanged).toBe(true);
    expect(JSON.stringify(result.sanitized)).not.toContain("provider_metadata");
  });

  it("removes the cost fields of usage and keeps token counts", () => {
    // Act
    const { sanitized } = extractUsage(CHAT_ANSWER);

    // Assert
    const { usage } = sanitized as { usage: Record<string, unknown> };
    for (const field of COST_FIELDS) {
      expect(usage).not.toHaveProperty(field);
    }
    expect(usage).toMatchObject({
      prompt_tokens: 15,
      completion_tokens: 1216,
      completion_tokens_details: { reasoning_tokens: 1210 },
    });
  });

  it("does not modify its input", () => {
    // Arrange
    const before = JSON.stringify(CHAT_ANSWER);

    // Act
    extractUsage(CHAT_ANSWER);

    // Assert
    expect(JSON.stringify(CHAT_ANSWER)).toBe(before);
  });

  it("bills gatewayCost rather than cost when they differ", () => {
    // Arrange
    const answer = structuredClone(CHAT_ANSWER);
    const gateway = answer.choices[0].message.provider_metadata.gateway;
    gateway.cost = "0.1";
    gateway.gatewayCost = "0.12";

    // Act + Assert
    expect(extractUsage(answer).costUsd).toBe(0.12);
  });

  it("falls back to cost when gatewayCost is absent or unusable", () => {
    // Arrange
    const answer = structuredClone(CHAT_ANSWER) as {
      choices: {
        message: { provider_metadata: { gateway: Record<string, unknown> } };
      }[];
    };
    const { gateway } = answer.choices[0].message.provider_metadata;
    gateway.gatewayCost = "not a number";
    gateway.cost = 0.5;

    // Act + Assert
    expect(extractUsage(answer).costUsd).toBe(0.5);
  });

  it.each([Number.NaN, -1, "-0.5", "abc", "", null])(
    "rejects the amount %s",
    (badAmount) => {
      // Arrange
      const answer = {
        id: GENERATION_ID,
        provider_metadata: {
          gateway: { gatewayCost: badAmount, cost: badAmount },
        },
      };

      // Act + Assert
      expect(extractUsage(answer).costUsd).toBeNull();
    }
  );

  it("accepts amounts as numbers and as strings", () => {
    // Act + Assert
    expect(
      extractUsage({ provider_metadata: { gateway: { gatewayCost: 0.25 } } })
        .costUsd
    ).toBe(0.25);
    expect(
      extractUsage({ provider_metadata: { gateway: { gatewayCost: "0.25" } } })
        .costUsd
    ).toBe(0.25);
  });

  it("treats a cost of zero as known", () => {
    // Act
    const { costUsd } = extractUsage({
      provider_metadata: { gateway: { gatewayCost: "0" } },
    });

    // Assert
    expect(costUsd).toBe(0);
  });

  it("takes cost when gatewayCost is zero but cost is positive", () => {
    // Act
    const fromMetadata = extractUsage({
      provider_metadata: { gateway: { gatewayCost: "0", cost: "0.4" } },
    });
    const fromUsage = extractUsage({ usage: { gateway_cost: 0, cost: 0.3 } });

    // Assert
    expect(fromMetadata.costUsd).toBe(0.4);
    expect(fromUsage.costUsd).toBe(0.3);
  });

  it("prefers a positive cost further down over a zero in the metadata", () => {
    // Act
    const { costUsd } = extractUsage({
      provider_metadata: { gateway: { gatewayCost: "0", cost: "0" } },
      usage: { cost: 0.2 },
    });

    // Assert
    expect(costUsd).toBe(0.2);
  });

  it("keeps other provider_metadata entries and drops the empty remainder", () => {
    // Act
    const kept = extractUsage({
      provider_metadata: { gateway: { cost: "1" }, openai: { cached: 1 } },
    });
    const emptied = extractUsage({
      provider_metadata: { gateway: { cost: "1" } },
    });

    // Assert
    expect(kept.sanitized).toEqual({
      provider_metadata: { openai: { cached: 1 } },
    });
    expect(emptied.sanitized).toEqual({});
  });

  it("reports no change and no cost for an object without the fields", () => {
    // Arrange
    const chunk = { id: GENERATION_ID, choices: [{ delta: { content: "x" } }] };

    // Act
    const result = extractUsage(chunk);

    // Assert
    expect(result).toEqual({
      costUsd: null,
      generationId: GENERATION_ID,
      webSearchCalls: null,
      tokenUsage: {
        inputTokens: null,
        cachedInputTokens: null,
        cacheWriteTokens: null,
      },
      sanitized: chunk,
      hasChanged: false,
    });
  });

  it("reads billableWebSearchCalls and strips it with the gateway metadata", () => {
    // Act
    const result = extractUsage(WEB_SEARCH_RESPONSES_ANSWER);

    // Assert
    expect(result.webSearchCalls).toBe(1);
    expect(result.costUsd).toBe(WEB_SEARCH_COST_USD);
    expect(JSON.stringify(result.sanitized)).not.toContain(
      "billableWebSearchCalls"
    );
    expect(JSON.stringify(result.sanitized)).toContain("web_search_call");
  });

  it("reads billableWebSearchCalls of a Responses terminal event", () => {
    // Act
    const result = extractUsage({
      type: "response.completed",
      response: WEB_SEARCH_RESPONSES_ANSWER,
    });

    // Assert
    expect(result.webSearchCalls).toBe(1);
  });

  it("has no search calls when the gateway reports none", () => {
    expect(extractUsage(RESPONSES_ANSWER).webSearchCalls).toBeNull();
  });

  it("does not take a non-generation id for a generation id", () => {
    // Act + Assert
    expect(extractUsage({ id: "resp_123" }).generationId).toBeNull();
    expect(extractUsage("text").generationId).toBeNull();
  });
});

const LEAK = /is_byok|market_cost|marketCost|cost_details|"cost"|gatewayCost/;

describe("a BYOK generation (the gateway debits nothing, the provider bills the owner)", () => {
  const MARKET = 0.000_029;
  const byokGateway = {
    cost: "0",
    marketCost: "0.000029",
    surchargeCost: "0",
    gatewayCost: "0",
    generationId: "gen_byok",
    routing: { finalProvider: "anthropic" },
  };
  const byokUsage = {
    prompt_tokens: 9,
    completion_tokens: 4,
    total_tokens: 13,
    cost: 0,
    is_byok: true,
    cost_details: {
      upstream_inference_cost: 0.000_029,
      upstream_inference_prompt_cost: 0,
      upstream_inference_completions_cost: 0,
    },
    market_cost: 0.000_029,
  };

  it("bills the market cost of a non-streamed chat answer and leaks nothing", () => {
    // Arrange
    const answer = {
      id: "gen_byok",
      choices: [
        {
          message: {
            role: "assistant",
            content: "hi",
            provider_metadata: { gateway: byokGateway },
          },
        },
      ],
      usage: byokUsage,
    };

    // Act
    const result = extractUsage(answer);

    // Assert
    expect(result.costUsd).toBe(MARKET);
    expect(result.generationId).toBe("gen_byok");
    expect(JSON.stringify(result.sanitized)).not.toMatch(LEAK);
    expect(JSON.stringify(result.sanitized)).not.toContain("provider_metadata");
    expect(result.sanitized).toMatchObject({
      usage: { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 },
    });
  });

  it("bills the market cost from the last chunk of a stream", () => {
    // Arrange
    const chunk = {
      id: "gen_byok",
      choices: [{ delta: { provider_metadata: { gateway: byokGateway } } }],
      usage: byokUsage,
    };

    // Act
    const result = extractUsage(chunk);

    // Assert
    expect(result.costUsd).toBe(MARKET);
    expect(result.hasChanged).toBe(true);
    expect(JSON.stringify(result.sanitized)).not.toMatch(LEAK);
  });

  it("bills the market cost of a Responses answer that carries only the gateway object", () => {
    // Arrange
    const answer = {
      id: "gen_byok",
      output: [],
      usage: { input_tokens: 9, output_tokens: 4 },
      provider_metadata: { gateway: byokGateway },
    };

    // Act
    const result = extractUsage(answer);

    // Assert
    expect(result.costUsd).toBe(MARKET);
    expect(JSON.stringify(result.sanitized)).not.toMatch(LEAK);
  });

  it("bills the upstream inference cost when only usage carries it", () => {
    // Act
    const result = extractUsage({
      usage: {
        cost: 0,
        gateway_cost: 0,
        cost_details: { upstream_inference_cost: 0.0004 },
      },
    });

    // Assert
    expect(result.costUsd).toBe(0.0004);
  });

  it("still reports a known zero when every field is zero", () => {
    // Act
    const result = extractUsage({
      provider_metadata: {
        gateway: { cost: "0", marketCost: "0", gatewayCost: "0" },
      },
    });

    // Assert
    expect(result.costUsd).toBe(0);
  });

  it("is unchanged for an ordinary generation, with and without a surcharge", () => {
    // Act
    const plain = extractUsage({
      provider_metadata: {
        gateway: {
          cost: "0.0002",
          marketCost: "0.0002",
          gatewayCost: "0.0002",
        },
      },
    });
    const surcharged = extractUsage({
      provider_metadata: {
        gateway: {
          cost: "0.00021",
          marketCost: "0.0002",
          surchargeCost: "0.00001",
          gatewayCost: "0.00021",
        },
      },
      usage: {
        cost: 0.000_21,
        gateway_cost: 0.000_21,
        market_cost: 0.0002,
        surcharge_cost: 0.000_01,
      },
    });

    // Assert
    expect(plain.costUsd).toBe(0.0002);
    expect(surcharged.costUsd).toBeCloseTo(0.000_21, 12);
  });
});
