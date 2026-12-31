import { describe, expect, it, vi } from "vitest";

import {
  readLookupModelText,
  toLookupModelOutput,
} from "@/lib/ai/tools/lookup-model-output";
import {
  formatExtractedContentForLLM,
  formatSearchResultsForLLM,
} from "@/lib/search/format-lookup-results";

vi.mock("server-only", () => ({}));

const PARAGRAPH =
  "Центральный банк сохранил ключевую ставку и объяснил решение инфляционными " +
  "ожиданиями, спросом на кредиты и состоянием рынка труда. ";

const searchResponse = {
  query: "ключевая ставка декабрь",
  responseTime: 900,
  cached: false,
  results: Array.from({ length: 5 }, (_, index) => ({
    title: `Банк России о ключевой ставке, материал ${index + 1}`,
    url: `https://news.example.test/economy/key-rate-${index + 1}`,
    content: PARAGRAPH.repeat(7),
    score: 0.912_345,
    publishedDate: "2026-12-20",
  })),
};

/** The stored result of `webSearch`, as the UI reads it. */
const searchOutput = {
  ...searchResponse,
  formattedResults: formatSearchResultsForLLM(searchResponse),
};

const extractResponse = {
  responseTime: 1500,
  successCount: 1,
  failedCount: 1,
  results: [
    {
      url: "https://docs.example.test/page",
      title: "Страница",
      content: PARAGRAPH.repeat(35),
      success: true,
    },
    {
      url: "https://docs.example.test/broken",
      title: "docs.example.test",
      content: "",
      success: false,
      error: "not found",
    },
  ],
};

const extractOutput = {
  ...extractResponse,
  formattedContent: formatExtractedContentForLLM(extractResponse),
};

describe("toLookupModelOutput", () => {
  it.each([
    ["search", searchOutput, searchResponse.results],
    ["page read", extractOutput, [extractResponse.results[0]]],
  ])(
    "sends one copy of a %s with what a citation needs",
    (_name, output, results) => {
      const modelOutput = toLookupModelOutput({ output });

      expect(modelOutput.type).toBe("text");
      const text = modelOutput.value as string;
      for (const result of results) {
        expect(text).toContain(result.title);
        expect(text).toContain(result.url);
        expect(text.split(result.url)).toHaveLength(2);
        expect(text).toContain(result.content);
      }
      expect(text.length).toBeLessThan(JSON.stringify(output).length * 0.55);
    }
  );

  it("keeps the date of a result and the pages that failed", () => {
    expect(readLookupModelText(searchOutput)).toContain(
      "Published: 2026-12-20"
    );
    expect(readLookupModelText(extractOutput)).toContain(
      "https://docs.example.test/broken: not found"
    );
  });

  it.each([
    ["a failure", { error: "The search failed.", results: [] }],
    ["a refusal", { error: "Not run", refusalReason: "balance" }],
    ["a stored result without the formatted copy", { results: [{ url: "u" }] }],
  ])("sends %s as it is", (_name, output) => {
    expect(toLookupModelOutput({ output })).toEqual({
      type: "json",
      value: output,
    });
  });
});
