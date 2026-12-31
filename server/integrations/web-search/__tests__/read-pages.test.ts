import { GatewayInternalServerError } from "@ai-sdk/gateway";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LookupError } from "@/server/integrations/web-search/lookup-error";
import {
  EXTRACT_TITLE_MAX_CHARS,
  readPages,
} from "@/server/integrations/web-search/read-pages";
import { runGatewayLookup } from "@/server/integrations/web-search/run-gateway-lookup";

vi.mock("@/server/integrations/web-search/run-gateway-lookup", () => ({
  runGatewayLookup: vi.fn(),
}));

type Lookup = Awaited<ReturnType<typeof runGatewayLookup>>;

const found = (url: string, text = "Page text", title = "Title"): Lookup => ({
  results: [{ id: url, title, url, text }],
  costUsd: 0.005,
});

/** Answers each address from a table; an address that is not in it fails. */
const answer = (table: Record<string, Lookup>): void => {
  vi.mocked(runGatewayLookup).mockImplementation(({ query }) => {
    const lookup = table[query];
    return lookup ? Promise.resolve(lookup) : Promise.reject(new Error("down"));
  });
};

const read = (urls: string[], signal?: AbortSignal) =>
  readPages({ urls, maxContentLength: 3000 }, signal);

describe("readPages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("looks up each address within its own host", async () => {
    const url = "https://www.a.example/page";
    answer({ [url]: found(url, "x".repeat(4000)) });

    const { response } = await read([url]);

    expect(response.results[0].content).toHaveLength(3000);
    expect(runGatewayLookup).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        query: url,
        timeoutMs: 30_000,
        config: expect.objectContaining({
          includeDomains: ["a.example"],
          contents: { text: { maxCharacters: 3000 } },
        }),
      })
    );
  });

  it("searches without tracking parameters and keeps the given address", async () => {
    const url = "https://a.example/article?id=2&ysclid=abc";
    const clean = "https://a.example/article?id=2";
    answer({ [clean]: found(clean) });

    const { response } = await read([url]);

    expect(response.results[0]).toMatchObject({ url, success: true });
  });

  it("never passes another page off as the requested one", async () => {
    const url = "https://a.example/article?id=2";
    answer({ [url]: found("https://a.example/article?id=3") });

    const { response, costsUsd } = await read([url]);

    expect(response).toMatchObject({ successCount: 0, failedCount: 1 });
    expect(response.results[0]).toMatchObject({
      url,
      content: "",
      success: false,
    });
    expect(costsUsd).toEqual([]);
  });

  it("returns the pages it read beside the ones it could not", async () => {
    const urls = [
      "https://a.example",
      "https://b.example",
      "https://c.example",
    ];
    answer({
      [urls[0]]: found(urls[0]),
      [urls[2]]: found("https://other.example"),
    });

    const { response, costsUsd } = await read(urls);

    expect(response).toMatchObject({ successCount: 1, failedCount: 2 });
    expect(response.results.map((page) => page.url)).toEqual(urls);
    expect(costsUsd).toEqual([0.005]);
  });

  it("throws when every lookup failed", async () => {
    answer({});

    await expect(read(["https://a.example"])).rejects.toThrow("down");
  });

  it("throws the refusal, not the first page's own error", async () => {
    const refusal = new GatewayInternalServerError({
      message: "failed",
      statusCode: 402,
    });
    vi.mocked(runGatewayLookup)
      .mockRejectedValueOnce(new LookupError("tool_error"))
      .mockRejectedValueOnce(refusal);

    await expect(read(["https://a.example", "https://b.example"])).rejects.toBe(
      refusal
    );
  });

  it("throws for a stopped turn, even with a page already read", async () => {
    const stop = new AbortController();
    stop.abort();
    answer({ "https://a.example": found("https://a.example") });

    await expect(
      read(["https://a.example", "https://b.example"], stop.signal)
    ).rejects.toThrow("down");
  });

  it("cuts a title that is too long", async () => {
    const url = "https://a.example";
    answer({ [url]: found(url, "word ".repeat(500), "") });

    const { response } = await read([url]);

    expect(response.results[0].title.length).toBeLessThanOrEqual(
      EXTRACT_TITLE_MAX_CHARS
    );
  });

  it("does not log the address of a failed page", async () => {
    answer({ "https://a.example": found("https://a.example") });

    await read(["https://a.example", "https://secret.example/token"]);

    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "secret.example"
    );
  });
});
