import { describe, expect, it } from "vitest";

import { extractUsage } from "@/server/modules/public-api/extract-cost";

import {
  CHAT_ANSWER,
  CHAT_LAST_CHUNK,
  COST_USD,
  GENERATION_ID,
  RESPONSES_ANSWER,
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
      sanitized: chunk,
      hasChanged: false,
    });
  });

  it("does not take a non-generation id for a generation id", () => {
    // Act + Assert
    expect(extractUsage({ id: "resp_123" }).generationId).toBeNull();
    expect(extractUsage("text").generationId).toBeNull();
  });
});
