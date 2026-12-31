import { describe, expect, it } from "vitest";

import { classifySearchFailure } from "@/lib/search/classify-search-failure";
import {
  SearchKeyMissingError,
  SearchProviderError,
  SearchQuotaExceededError,
  SearchTransportError,
} from "@/lib/search/search-types";
import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";

const classifyStatus = (status: number) =>
  classifySearchFailure(new SearchProviderError(status, "Tavily"));

describe("classifySearchFailure", () => {
  it.each([401, 432, 433])("takes %i as a refused account", (status) => {
    expect(classifyStatus(status)).toEqual({ kind: "refused", code: status });
  });

  it("takes a missing key as a refused account", () => {
    expect(classifySearchFailure(new SearchKeyMissingError())).toEqual({
      kind: "refused",
      code: "no_key",
    });
  });

  it.each([403, 429, 500, 502, 503, 504])(
    "takes %i as unavailable",
    (status) => {
      expect(classifyStatus(status)).toEqual({
        kind: "unavailable",
        code: status,
      });
    }
  );

  it.each([
    ["timeout", new OutboundTimeoutError("Tavily /search", 1000)],
    ["network", new SearchTransportError("network")],
    ["unusable_answer", new SearchTransportError("unusable_answer")],
  ])("takes a failure of kind %s as unavailable", (code, error) => {
    expect(classifySearchFailure(error)).toEqual({ kind: "unavailable", code });
  });

  it.each([400, 402, 404, 413, 422, 431, 434])("ignores %i", (status) => {
    expect(classifyStatus(status)).toBeNull();
  });

  it.each([
    [
      "a refused query",
      new Error("Search query must be at least 3 characters"),
    ],
    ["a refused url list", new Error("At least one URL is required")],
    ["a stop", new DOMException("user-stop", "AbortError")],
    ["a bug", new TypeError("x is not a function")],
    ["a quota", new SearchQuotaExceededError(1, 1, new Date(0))],
    ["nothing", undefined],
  ])("ignores %s", (_case, error) => {
    expect(classifySearchFailure(error)).toBeNull();
  });
});
