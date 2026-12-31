import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { classifySearchFailure } from "@/lib/search/classify-search-failure";
import { exaResponse } from "@/server/integrations/web-search/__tests__/gateway-response";
import { runGatewayLookup } from "@/server/integrations/web-search/run-gateway-lookup";

/** What the real client throws, as the classifier gets it. */
const failureOf = async (signal?: AbortSignal) => {
  const error = await runGatewayLookup({
    query: "news",
    config: {},
    timeoutMs: 20_000,
    signal,
  }).then(
    () => {
      throw new Error("the lookup did not fail");
    },
    (reason: unknown) => reason
  );
  return classifySearchFailure(error);
};

const answer = (respond: () => Response | Promise<Response>) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve().then(respond));

const errorBody = (status: number, type: string, message = "failed") =>
  Response.json({ error: { type, message } }, { status });

describe("a lookup the gateway fails", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["test", "production"])(
    "is refused for a bad credential (NODE_ENV %s)",
    async (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      answer(() => errorBody(401, "authentication_error"));

      await expect(failureOf()).resolves.toEqual({
        kind: "refused",
        code: 401,
      });
    }
  );

  it("is refused without any credential", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "");
    answer(() => errorBody(401, "authentication_error"));

    await expect(failureOf()).resolves.toEqual({ kind: "refused", code: 401 });
  });

  it.each([
    [403, "forbidden", "failed", 403],
    [402, "insufficient_funds", "Insufficient funds", 402],
    [400, "invalid_request_error", "API key budget exceeded.", 402],
    [429, "rate_limit_exceeded", "Insufficient credits", 402],
  ])("is refused for %i %s: %s", async (status, type, message, code) => {
    answer(() => errorBody(status, type, message));

    await expect(failureOf()).resolves.toEqual({ kind: "refused", code });
  });

  it.each([
    [400, "invalid_request_error"],
    [404, "model_not_found"],
    [408, "timeout_error"],
    [424, "failed_dependency"],
    [429, "rate_limit_exceeded"],
    [500, "internal_server_error"],
  ])("is unavailable for %i %s", async (status, type) => {
    answer(() => errorBody(status, type));

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: status,
    });
  });

  it("is unavailable for an error page", async () => {
    answer(() => new Response("<html></html>", { status: 503 }));

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: 503,
    });
  });

  it("is unavailable for an answer that cannot be read", async () => {
    answer(() => new Response("<html></html>", { status: 200 }));

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: "unusable_answer",
    });
  });

  const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };

  it.each([
    ["an empty object", {}],
    ["an error object", { error: { message: "failed" } }],
    [
      "an answer without usage",
      { content: [], finishReason: { unified: "stop" } },
    ],
    [
      "a tool result without its call",
      {
        content: [
          {
            type: "tool-result",
            toolCallId: "lost",
            toolName: "exa_search",
            result: { results: [] },
            providerExecuted: true,
          },
        ],
        finishReason: { unified: "stop" },
        usage,
        warnings: [],
      },
    ],
  ])("is unavailable for a 200 with %s", async (_case, body) => {
    answer(() => Response.json(body));

    await expect(failureOf()).resolves.toMatchObject({ kind: "unavailable" });
  });

  it("says nothing about the service for a filtered answer", async () => {
    answer(() =>
      Response.json({
        content: [],
        finishReason: { unified: "content-filter" },
        usage,
        warnings: [],
      })
    );

    await expect(failureOf()).resolves.toBeNull();
  });

  it("ignores a spending phrase echoed from the query", async () => {
    answer(() =>
      errorBody(
        400,
        "invalid_request_error",
        "Invalid query: why was my budget exceeded and insufficient funds"
      )
    );

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: 400,
    });
  });

  it("is unavailable for a network failure", async () => {
    answer(() => {
      throw new TypeError("fetch failed", { cause: new Error("ECONNRESET") });
    });

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: "network",
    });
  });

  it("is unavailable when the helper calls no tool", async () => {
    answer(() =>
      Response.json({
        content: [{ type: "text", text: "ok" }],
        finishReason: { unified: "stop" },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      })
    );

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: "no_tool_result",
    });
  });

  it("is unavailable when the tool fails", async () => {
    answer(() =>
      exaResponse({
        output: { error: "api_error", message: "down" },
        isError: true,
      })
    );

    await expect(failureOf()).resolves.toEqual({
      kind: "unavailable",
      code: "tool_error",
    });
  });

  it.each([
    ["the deadline passes", "TimeoutError", true],
    ["the turn is stopped", "AbortError", false],
  ])("when %s", async (_case, name, isDeadline) => {
    const controller = new AbortController();
    if (isDeadline) {
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    }
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        })
    );

    const failure = failureOf(isDeadline ? undefined : controller.signal);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    controller.abort(new DOMException("end", name));

    await expect(failure).resolves.toEqual(
      isDeadline ? { kind: "unavailable", code: "timeout" } : null
    );
  });
});
