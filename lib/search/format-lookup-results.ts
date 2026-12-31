import type { UrlExtractResponse, WebSearchResponse } from "./search-types";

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
