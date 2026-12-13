import { describe, expect, it } from "vitest";

import {
  extractTokenUsage,
  mergeTokenUsage,
} from "@/server/modules/public-api/extract-token-usage";

const NONE = {
  inputTokens: null,
  cachedInputTokens: null,
  cacheWriteTokens: null,
};

describe("extractTokenUsage", () => {
  it("reads the chat shape", () => {
    // Arrange
    const answer = {
      usage: {
        prompt_tokens: 5000,
        prompt_tokens_details: { cached_tokens: 4096 },
        cache_creation_input_tokens: 800,
      },
    };

    // Act / Assert
    expect(extractTokenUsage(answer)).toEqual({
      inputTokens: 5000,
      cachedInputTokens: 4096,
      cacheWriteTokens: 800,
    });
  });

  it("reads the Responses shape, also under response (a stream's last event)", () => {
    // Arrange
    const usage = {
      input_tokens: 7000,
      input_tokens_details: { cached_tokens: 6000, cache_write_tokens: 900 },
    };
    const expected = {
      inputTokens: 7000,
      cachedInputTokens: 6000,
      cacheWriteTokens: 900,
    };

    // Act / Assert
    expect(extractTokenUsage({ usage })).toEqual(expected);
    expect(extractTokenUsage({ response: { usage } })).toEqual(expected);
  });

  it("gives null for missing fields", () => {
    expect(extractTokenUsage({ usage: { prompt_tokens: 12 } })).toEqual({
      ...NONE,
      inputTokens: 12,
    });
    expect(extractTokenUsage({ usage: {} })).toEqual(NONE);
    expect(extractTokenUsage({})).toEqual(NONE);
  });

  it("gives null for anything that is not a finite non-negative number", () => {
    // Act
    const result = extractTokenUsage({
      usage: {
        prompt_tokens: "5000",
        prompt_tokens_details: { cached_tokens: -1 },
        cache_creation_input_tokens: Number.POSITIVE_INFINITY,
      },
    });

    // Assert
    expect(result).toEqual(NONE);
  });

  it("gives null for a value that is not an object", () => {
    expect(extractTokenUsage(null)).toEqual(NONE);
    expect(extractTokenUsage("x")).toEqual(NONE);
    expect(extractTokenUsage({ usage: [1] })).toEqual(NONE);
  });
});

describe("mergeTokenUsage", () => {
  it("lets the newer value win and keeps the older where the newer is null", () => {
    expect(
      mergeTokenUsage(
        { inputTokens: 1, cachedInputTokens: 2, cacheWriteTokens: null },
        { inputTokens: 5, cachedInputTokens: null, cacheWriteTokens: 3 }
      )
    ).toEqual({ inputTokens: 5, cachedInputTokens: 2, cacheWriteTokens: 3 });
  });
});
