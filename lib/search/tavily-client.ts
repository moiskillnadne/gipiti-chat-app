import {
  fetchWithDeadline,
  OutboundTimeoutError,
} from "@/server/http/fetch-with-deadline";

import {
  SearchKeyMissingError,
  SearchProviderError,
  SearchTransportError,
  type TavilyApiResponse,
  type TavilyExtractApiResponse,
  type TavilySearchParams,
  type UrlExtractParams,
  type UrlExtractResponse,
  type UrlExtractResult,
  type WebSearchResponse,
  type WebSearchResult,
} from "./search-types";

const TAVILY_API_URL = "https://api.tavily.com/search";
const TAVILY_EXTRACT_API_URL = "https://api.tavily.com/extract";

// Both stay under the time a stop waits for a running tool (45 s).
// A basic search answers in a few seconds.
export const TAVILY_SEARCH_TIMEOUT_MS = 20_000;
// Reading up to three pages takes longer than a search.
export const TAVILY_EXTRACT_TIMEOUT_MS = 30_000;

export const EXTRACT_TITLE_MAX_CHARS = 200;

const toRequestError = (error: unknown, signal?: AbortSignal): unknown => {
  const isOwnKind =
    signal?.aborted ||
    error instanceof SearchProviderError ||
    error instanceof OutboundTimeoutError ||
    error instanceof SearchTransportError;

  return isOwnKind
    ? error
    : new SearchTransportError("network", { cause: error });
};

const postToTavily = async <T>({
  url,
  body,
  timeoutMs,
  signal,
}: {
  url: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<T> => {
  try {
    return await fetchWithDeadline({
      url,
      operation: `Tavily ${new URL(url).pathname}`,
      timeoutMs,
      signal,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      read: async (response) => {
        if (!response.ok) {
          throw new SearchProviderError(response.status, "Tavily");
        }

        try {
          return (await response.json()) as T;
        } catch (error) {
          // Not JSON. A broken connection while reading is a network failure.
          throw error instanceof SyntaxError
            ? new SearchTransportError("unusable_answer", { cause: error })
            : error;
        }
      },
    });
  } catch (error) {
    throw toRequestError(error, signal);
  }
};

function sanitizeSearchQuery(query: string): string {
  return query
    .slice(0, 400)
    .replace(/[<>{}|\\^`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function transformTavilyResponse(
  response: TavilyApiResponse,
  responseTime: number,
  cached: boolean
): WebSearchResponse {
  const results: WebSearchResult[] = response.results.map((result) => ({
    title: result.title,
    url: result.url,
    content: result.content,
    score: result.score,
    publishedDate: result.published_date,
    rawContent: result.raw_content,
  }));

  return {
    query: response.query,
    results,
    responseTime,
    cached,
  };
}

export async function searchWithTavily(
  params: TavilySearchParams,
  signal?: AbortSignal
): Promise<WebSearchResponse> {
  const apiKey = process.env.TAVILY_API_KEY;

  if (!apiKey) {
    throw new SearchKeyMissingError();
  }

  const sanitizedQuery = sanitizeSearchQuery(params.query);

  if (sanitizedQuery.length < 3) {
    throw new Error("Search query must be at least 3 characters");
  }

  const startTime = Date.now();

  const requestBody = {
    api_key: apiKey,
    query: sanitizedQuery,
    search_depth: params.searchDepth || "basic",
    max_results: params.maxResults || 5,
    include_raw_content: params.includeRawContent || false,
    include_images: params.includeImages || false,
  };

  const data = await postToTavily<TavilyApiResponse>({
    url: TAVILY_API_URL,
    body: requestBody,
    timeoutMs: TAVILY_SEARCH_TIMEOUT_MS,
    signal,
  });

  if (!Array.isArray(data?.results)) {
    throw new SearchTransportError("unusable_answer");
  }

  const responseTime = Date.now() - startTime;

  return transformTavilyResponse(data, responseTime, false);
}

export function formatSearchResultsForLLM(response: WebSearchResponse): string {
  if (response.results.length === 0) {
    return `Web search for "${response.query}" returned no results.`;
  }

  const header = `Web search for "${response.query}" returned ${response.results.length} results:\n\n`;

  const results = response.results
    .map(
      (r, i) =>
        `[${i + 1}] ${r.title}\n` +
        `URL: ${r.url}\n` +
        `${r.content}\n` +
        (r.publishedDate ? `Published: ${r.publishedDate}\n` : "")
    )
    .join("\n---\n");

  return header + results;
}

export async function extractUrlWithTavily(
  params: UrlExtractParams,
  signal?: AbortSignal
): Promise<UrlExtractResponse> {
  const apiKey = process.env.TAVILY_API_KEY;

  if (!apiKey) {
    throw new SearchKeyMissingError();
  }

  if (params.urls.length === 0) {
    throw new Error("At least one URL is required");
  }

  const startTime = Date.now();

  const requestBody = {
    api_key: apiKey,
    urls: params.urls,
  };

  const data = await postToTavily<TavilyExtractApiResponse>({
    url: TAVILY_EXTRACT_API_URL,
    body: requestBody,
    timeoutMs: TAVILY_EXTRACT_TIMEOUT_MS,
    signal,
  });

  const responseTime = Date.now() - startTime;

  if (typeof data !== "object" || data === null) {
    throw new SearchTransportError("unusable_answer");
  }

  const results: UrlExtractResult[] = [];
  let successCount = 0;
  let failedCount = 0;

  for (const result of data.results || []) {
    const content = result.raw_content || "";
    const truncatedContent = params.maxContentLength
      ? content.slice(0, params.maxContentLength)
      : content;

    const lines = truncatedContent.split("\n");
    // A page of one line would otherwise be its own title, sent twice.
    const title =
      lines[0]?.trim().slice(0, EXTRACT_TITLE_MAX_CHARS) ||
      extractDomainFromUrl(result.url);

    results.push({
      url: result.url,
      title,
      content: truncatedContent,
      success: true,
    });
    successCount++;
  }

  for (const failed of data.failed_results || []) {
    results.push({
      url: failed.url,
      title: extractDomainFromUrl(failed.url),
      content: "",
      success: false,
      error: failed.error,
    });
    failedCount++;
  }

  return {
    results,
    responseTime,
    successCount,
    failedCount,
  };
}

function extractDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function formatExtractedContentForLLM(
  response: UrlExtractResponse
): string {
  if (response.results.length === 0) {
    return "No content could be extracted from the provided URLs.";
  }

  const header = `Extracted content from ${response.successCount} URL(s):\n\n`;

  const results = response.results
    .filter((r) => r.success)
    .map(
      (r, i) =>
        `[${i + 1}] ${r.title}\n` +
        `URL: ${r.url}\n` +
        `Content:\n${r.content}\n` +
        (r.publishedDate ? `Published: ${r.publishedDate}\n` : "")
    )
    .join("\n---\n");

  const failures = response.results.filter((r) => !r.success);
  const failureSection =
    failures.length > 0
      ? `\n\nFailed to extract from ${failures.length} URL(s):\n${failures.map((f) => `- ${f.url}: ${f.error}`).join("\n")}`
      : "";

  return header + results + failureSection;
}
