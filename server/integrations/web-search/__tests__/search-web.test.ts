import { beforeEach, describe, expect, it, vi } from "vitest";

import { runGatewayLookup } from "@/server/integrations/web-search/run-gateway-lookup";
import {
  SEARCH_EXCERPT_MAX_CHARS,
  searchWeb,
} from "@/server/integrations/web-search/search-web";

vi.mock("@/server/integrations/web-search/run-gateway-lookup", () => ({
  runGatewayLookup: vi.fn(),
}));

describe("searchWeb", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(runGatewayLookup).mockResolvedValue({
      results: [],
      costUsd: 0.0048,
    });
  });

  it("sends a long query whole, up to 400 characters", async () => {
    const query = "налоги ".repeat(40).trim();

    const { response, costUsd } = await searchWeb({ query, maxResults: 3 });

    expect(query.length).toBeGreaterThan(128);
    expect(response.query).toBe(query);
    expect(costUsd).toBe(0.0048);
    expect(runGatewayLookup).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        query,
        timeoutMs: 20_000,
        config: expect.objectContaining({ type: "instant", numResults: 3 }),
      })
    );
  });

  it("drops brackets and extra spaces from the query", async () => {
    const { response } = await searchWeb({
      query: "  <weather>   today ",
      maxResults: 5,
    });

    expect(response.query).toBe("weather today");
  });

  it("joins and cuts the excerpts of a result", async () => {
    vi.mocked(runGatewayLookup).mockResolvedValue({
      results: [
        {
          id: "1",
          title: "",
          url: "https://a.example",
          highlights: ["a".repeat(1000), "b".repeat(1000)],
          publishedDate: null,
        },
      ],
      costUsd: null,
    });

    const { response } = await searchWeb({ query: "news", maxResults: 5 });

    const [result] = response.results;
    expect(result.content).toHaveLength(SEARCH_EXCERPT_MAX_CHARS);
    expect(result.content).toContain("a ... b");
    expect(result.title).toBe("https://a.example");
    expect(result.publishedDate).toBeUndefined();
  });

  it("refuses a query with nothing to search for", async () => {
    await expect(
      searchWeb({ query: "<>  a", maxResults: 5 })
    ).rejects.toThrow();
    expect(runGatewayLookup).not.toHaveBeenCalled();
  });
});
