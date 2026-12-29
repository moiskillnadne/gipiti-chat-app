import { describe, expect, it } from "vitest";

import { isModelMatch } from "../search-models";

describe("isModelMatch", () => {
  it("matches a part of the name whatever the case", () => {
    expect(isModelMatch("Claude Sonnet 5.6 Anthropic", "sonn")).toBe(true);
  });

  it("needs every word of the query", () => {
    expect(isModelMatch("Claude Sonnet 5.6 Anthropic", "claude opus")).toBe(
      false
    );
  });

  it("finds a model by its vendor", () => {
    expect(isModelMatch("Claude Sonnet 5.6 Anthropic", "anthropic")).toBe(true);
  });

  it("keeps everything for an empty query", () => {
    expect(isModelMatch("Sonar Perplexity", "  ")).toBe(true);
  });
});
