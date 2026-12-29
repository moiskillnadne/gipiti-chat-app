import { describe, expect, it } from "vitest";

import { catalogModels } from "@/lib/marketing/models-catalog";
import { modelsSearchContent } from "@/lib/marketing/models-page-content";

import { isModelMatch, toSearchText } from "../search-models";

const findBy = (query: string): string[] =>
  catalogModels
    .filter((model) => isModelMatch(toSearchText(model), query))
    .map((model) => model.name);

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

describe("the catalog search", () => {
  it.each(modelsSearchContent.placeholder.split(", "))(
    "finds a model by the placeholder's example %s",
    (example) => {
      expect(findBy(example)).not.toEqual([]);
    }
  );

  it.each([
    ["чат гпт", "GPT-6 Sol"],
    ["ЧатГПТ", "GPT-6 Sol"],
    ["chat-gpt", "GPT-6 Sol"],
    ["gpt6 sol", "GPT-6 Sol"],
    ["клод", "Claude Opus 5"],
    ["джемини", "Gemini 3.1 Pro"],
    ["нанобанана", "Nano Banana Pro"],
    ["клинг", "Kling 4.5"],
    ["дипсик", "DeepSeek V4 Pro"],
    ["грок", "Grok 4.7"],
  ])("finds %s", (query, name) => {
    expect(findBy(query)).toContain(name);
  });

  it("does not join the end of one name with the start of another", () => {
    expect(isModelMatch("Sonar|Perplexity", "sonarperp")).toBe(false);
  });
});
