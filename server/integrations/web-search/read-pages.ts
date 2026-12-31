import { pickTellingError } from "@/lib/search/classify-search-failure";
import type {
  UrlExtractParams,
  UrlExtractResponse,
  UrlExtractResult,
} from "@/lib/search/search-types";
import { describeLookupError } from "./describe-lookup-error";
import type { ExaSearchResult } from "./exa-types";
import { runGatewayLookup } from "./run-gateway-lookup";
import { isSamePageUrl } from "./same-page-url";
import { stripTrackingParams } from "./strip-tracking-params";
import { withoutWww } from "./without-www";

/**
 * Stays under the time a stop waits for a running tool (45 s). The pages are
 * read side by side, so it limits the whole call.
 */
export const PAGE_READ_TIMEOUT_MS = 30_000;

export const EXTRACT_TITLE_MAX_CHARS = 200;

/** The requested page is picked from these by its address. */
const PAGE_READ_RESULTS = 3;

const PAGE_NOT_FOUND = "The page could not be read at this address.";
const PAGE_READ_FAILED = "Reading this page failed.";

type PageRead = {
  result: UrlExtractResult;
  /** USD; null when the gateway did not say. */
  costUsd: number | null;
};

const extractDomainFromUrl = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

const toFailedPage = (url: string, error: string): PageRead => ({
  result: {
    url,
    title: extractDomainFromUrl(url),
    content: "",
    success: false,
    error,
  },
  costUsd: null,
});

const toPageResult = (
  url: string,
  found: ExaSearchResult,
  maxContentLength: number
): UrlExtractResult => {
  const content = (found.text ?? "").slice(0, maxContentLength);
  const title = (found.title?.trim() || content.split("\n")[0]?.trim() || "")
    .slice(0, EXTRACT_TITLE_MAX_CHARS)
    .trim();

  return {
    url,
    title: title || extractDomainFromUrl(url),
    content,
    success: true,
  };
};

const readPage = async (
  url: string,
  maxContentLength: number,
  signal?: AbortSignal
): Promise<PageRead> => {
  const { results, costUsd } = await runGatewayLookup({
    query: stripTrackingParams(url),
    config: {
      type: "instant",
      numResults: PAGE_READ_RESULTS,
      includeDomains: [withoutWww(new URL(url).hostname)],
      contents: { text: { maxCharacters: maxContentLength } },
    },
    timeoutMs: PAGE_READ_TIMEOUT_MS,
    signal,
  });
  // Another page is never passed off as the one that was asked for.
  const found = results.find(
    (result) => isSamePageUrl(url, result.url) && result.text?.trim()
  );

  return found
    ? { result: toPageResult(url, found, maxContentLength), costUsd }
    : toFailedPage(url, PAGE_NOT_FOUND);
};

/**
 * Reads each address with a lookup of its own. A page that could not be read
 * is a failed entry. Throws when the turn was stopped, or when every lookup
 * itself failed. `costsUsd` has one item per page that was read.
 */
export const readPages = async (
  { urls, maxContentLength }: Required<UrlExtractParams>,
  signal?: AbortSignal
): Promise<{ response: UrlExtractResponse; costsUsd: (number | null)[] }> => {
  const startTime = Date.now();
  const outcomes = await Promise.allSettled(
    urls.map((url) => readPage(url, maxContentLength, signal))
  );
  const failures = outcomes.filter((outcome) => outcome.status === "rejected");

  if (failures.length > 0 && signal?.aborted) {
    throw failures[0].reason;
  }
  if (failures.length === urls.length) {
    throw pickTellingError(failures.map((failure) => failure.reason));
  }

  const pages = outcomes.map((outcome, index) => {
    if (outcome.status === "fulfilled") {
      return outcome.value;
    }
    console.error(
      "[web-search] a page read failed",
      describeLookupError(outcome.reason)
    );
    return toFailedPage(urls[index], PAGE_READ_FAILED);
  });
  const readOnes = pages.filter((page) => page.result.success);

  return {
    response: {
      results: pages.map((page) => page.result),
      responseTime: Date.now() - startTime,
      successCount: readOnes.length,
      failedCount: pages.length - readOnes.length,
    },
    costsUsd: readOnes.map((page) => page.costUsd),
  };
};
