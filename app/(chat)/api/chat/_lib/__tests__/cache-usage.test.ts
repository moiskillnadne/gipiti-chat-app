import type { LanguageModelUsage } from "ai";
import { describe, expect, it } from "vitest";

import {
  readGatewayRouting,
  summarizeCacheUsage,
  withLegacyTokenFields,
} from "../usage";

const buildUsage = (
  inputTokens: number | undefined,
  details: Partial<LanguageModelUsage["inputTokenDetails"]> = {}
): LanguageModelUsage => ({
  inputTokens,
  inputTokenDetails: {
    noCacheTokens: undefined,
    cacheReadTokens: undefined,
    cacheWriteTokens: undefined,
    ...details,
  },
  outputTokens: 10,
  outputTokenDetails: { textTokens: 10, reasoningTokens: undefined },
  totalTokens: 10,
});

describe("summarizeCacheUsage", () => {
  it("sums every step of the turn", () => {
    // Arrange
    const steps = [
      buildUsage(1000, {
        cacheReadTokens: 800,
        cacheWriteTokens: 100,
        noCacheTokens: 100,
      }),
      buildUsage(1500, {
        cacheReadTokens: 1000,
        cacheWriteTokens: 300,
        noCacheTokens: 200,
      }),
    ];

    // Act
    const summary = summarizeCacheUsage(steps);

    // Assert
    expect(summary).toEqual({
      inputTokens: 2500,
      cacheReadTokens: 1800,
      cacheWriteTokens: 400,
      noCacheTokens: 300,
    });
  });

  it("counts missing values as 0", () => {
    // Act
    const summary = summarizeCacheUsage([buildUsage(undefined)]);

    // Assert
    expect(summary).toEqual({
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      noCacheTokens: 0,
    });
  });

  it("derives noCacheTokens from input, read and write when absent", () => {
    // Act
    const summary = summarizeCacheUsage([
      buildUsage(1000, { cacheReadTokens: 600, cacheWriteTokens: 100 }),
      buildUsage(50, { cacheReadTokens: 80 }),
    ]);

    // Assert: 300 for the first step, floored at 0 for the second.
    expect(summary.noCacheTokens).toBe(300);
  });

  it("returns zeros for a turn with no steps", () => {
    expect(summarizeCacheUsage([]).inputTokens).toBe(0);
  });
});

describe("readGatewayRouting", () => {
  it("reads a well-formed routing block", () => {
    // Arrange
    const providerMetadata = {
      gateway: {
        routing: {
          finalProvider: "anthropic",
          clientSessionIdSource: "fingerprint",
          affinity: { pinned: true, pinnedProvider: "anthropic" },
        },
      },
    };

    // Act
    const facts = readGatewayRouting(providerMetadata);

    // Assert
    expect(facts).toEqual({
      finalProvider: "anthropic",
      clientSessionIdSource: "fingerprint",
      isAffinityPinned: true,
      affinityPinnedProvider: "anthropic",
    });
  });

  it("returns nulls when the metadata is missing", () => {
    const empty = {
      finalProvider: null,
      clientSessionIdSource: null,
      isAffinityPinned: null,
      affinityPinnedProvider: null,
    };

    expect(readGatewayRouting(undefined)).toEqual(empty);
    expect(readGatewayRouting({ gateway: {} })).toEqual(empty);
    expect(readGatewayRouting("text")).toEqual(empty);
  });

  it("returns null for a field of the wrong type", () => {
    // Act
    const facts = readGatewayRouting({
      gateway: {
        routing: {
          finalProvider: 5,
          clientSessionIdSource: { id: 1 },
          affinity: { pinned: "yes", pinnedProvider: null },
        },
      },
    });

    // Assert
    expect(facts).toEqual({
      finalProvider: null,
      clientSessionIdSource: null,
      isAffinityPinned: null,
      affinityPinnedProvider: null,
    });
  });
});

describe("withLegacyTokenFields", () => {
  it("maps cache write tokens next to cache read tokens", () => {
    // Act
    const mapped = withLegacyTokenFields(
      buildUsage(100, { cacheReadTokens: 40, cacheWriteTokens: 25 })
    );

    // Assert
    expect(mapped.cachedInputTokens).toBe(40);
    expect(mapped.cacheWriteTokens).toBe(25);
  });
});
