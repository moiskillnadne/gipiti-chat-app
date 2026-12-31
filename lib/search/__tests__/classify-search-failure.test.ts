import {
  GatewayInternalServerError,
  GatewayResponseError,
} from "@ai-sdk/gateway";
import { describe, expect, it } from "vitest";

import {
  classifySearchFailure,
  pickTellingError,
} from "@/lib/search/classify-search-failure";
import { LookupError } from "@/server/integrations/web-search/lookup-error";

const withStatus = (statusCode: number) =>
  new GatewayInternalServerError({ message: "failed", statusCode });

describe("classifySearchFailure", () => {
  it.each([401, 402, 403] as const)("takes %i as refused", (code) => {
    expect(classifySearchFailure(withStatus(code))).toEqual({
      kind: "refused",
      code,
    });
  });

  it.each([400, 404, 408, 424, 429, 500, 502, 503])(
    "takes %i as unavailable",
    (code) => {
      expect(classifySearchFailure(withStatus(code))).toEqual({
        kind: "unavailable",
        code,
      });
    }
  );

  it.each([409, 413, 422])("ignores %i", (status) => {
    expect(classifySearchFailure(withStatus(status))).toBeNull();
  });

  it("reads an error made of a successful answer as unreadable", () => {
    const error = new GatewayResponseError({ statusCode: 200 });

    expect(classifySearchFailure(error)).toEqual({
      kind: "unavailable",
      code: "unusable_answer",
    });
  });

  it("counts a missing tool result of either lookup", () => {
    const error = new LookupError("no_tool_result");
    const failure = { kind: "unavailable", code: "no_tool_result" };

    expect(classifySearchFailure(error)).toEqual(failure);
    expect(classifySearchFailure(error, { isPageRead: true })).toEqual(failure);
  });

  it("counts a tool error of a search, not of a page read", () => {
    const error = new LookupError("tool_error");

    expect(classifySearchFailure(error)).toEqual({
      kind: "unavailable",
      code: "tool_error",
    });
    expect(classifySearchFailure(error, { isPageRead: true })).toBeNull();
  });

  it.each([
    [
      "a refused query",
      new Error("Search query must be at least 3 characters"),
    ],
    ["a stop", new DOMException("user-stop", "AbortError")],
    ["a bug", new TypeError("x is not a function")],
    ["nothing", undefined],
  ])("ignores %s", (_case, error) => {
    expect(classifySearchFailure(error)).toBeNull();
  });
});

describe("pickTellingError", () => {
  const badPage = new LookupError("tool_error");
  const busy = withStatus(503);
  const refused = withStatus(402);

  it.each([
    ["a refusal over the rest", [badPage, busy, refused], refused],
    ["an outage over a bad page", [badPage, busy], busy],
    ["the first of errors that say nothing", [badPage], badPage],
  ])("takes %s", (_case, errors, expected) => {
    expect(pickTellingError(errors)).toBe(expected);
  });
});
