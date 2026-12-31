import type {
  WebSearchResponse,
  WebSearchResult,
} from "@/lib/search/search-types";
import type { ExaSearchResult } from "./exa-types";
import { runGatewayLookup } from "./run-gateway-lookup";

/** Stays under the time a stop waits for a running tool (45 s). */
export const SEARCH_TIMEOUT_MS = 20_000;

/** The longest excerpt of one result, near what the turn budget expects. */
export const SEARCH_EXCERPT_MAX_CHARS = 1500;

const sanitizeSearchQuery = (query: string): string =>
  query
    .slice(0, 400)
    .replace(/[<>{}|\\^`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const toSearchResult = (result: ExaSearchResult): WebSearchResult => {
  const excerpt = result.highlights?.length
    ? result.highlights.join(" ... ")
    : (result.text ?? "");

  return {
    title: result.title || result.url,
    url: result.url,
    content: excerpt.slice(0, SEARCH_EXCERPT_MAX_CHARS),
    score: result.highlightScores?.[0] ?? 0,
    publishedDate: result.publishedDate ?? undefined,
  };
};

export const searchWeb = async (
  { query, maxResults }: { query: string; maxResults: number },
  signal?: AbortSignal
): Promise<{ response: WebSearchResponse; costUsd: number | null }> => {
  const sanitizedQuery = sanitizeSearchQuery(query);

  if (sanitizedQuery.length < 3) {
    throw new Error("Search query must be at least 3 characters");
  }

  const startTime = Date.now();
  const { results, costUsd } = await runGatewayLookup({
    query: sanitizedQuery,
    config: {
      type: "instant",
      numResults: maxResults,
      contents: {
        highlights: { maxCharacters: SEARCH_EXCERPT_MAX_CHARS },
      },
    },
    timeoutMs: SEARCH_TIMEOUT_MS,
    signal,
  });

  return {
    response: {
      query: sanitizedQuery,
      results: results.slice(0, maxResults).map(toSearchResult),
      responseTime: Date.now() - startTime,
      cached: false,
    },
    costUsd,
  };
};
