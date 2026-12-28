import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EXTRACT_TITLE_MAX_CHARS,
  extractUrlWithTavily,
} from "@/lib/search/tavily-client";

describe("extractUrlWithTavily", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("cuts the title of a page that is one long line", async () => {
    vi.stubEnv("TAVILY_API_KEY", "test-key");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        results: [
          { url: "https://a.example", raw_content: "word ".repeat(500) },
        ],
      })
    );

    const { results } = await extractUrlWithTavily({
      urls: ["https://a.example"],
    });

    expect(results[0].title).toHaveLength(EXTRACT_TITLE_MAX_CHARS);
    expect(results[0].content).toHaveLength(2500);
  });
});
