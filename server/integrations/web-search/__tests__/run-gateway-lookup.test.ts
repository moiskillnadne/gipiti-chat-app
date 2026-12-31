import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { describeLookupError } from "@/server/integrations/web-search/describe-lookup-error";
import { LookupError } from "@/server/integrations/web-search/lookup-error";
import { runGatewayLookup } from "@/server/integrations/web-search/run-gateway-lookup";
import { exaResponse, exaResults } from "./gateway-response";

const run = (signal?: AbortSignal) =>
  runGatewayLookup({
    query: "weather",
    config: { type: "instant", numResults: 5 },
    timeoutMs: 20_000,
    signal,
  });

const answerWith = (response: () => Response) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => response());

describe("runGatewayLookup", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("asks once, with one tool, a deadline and no training", async () => {
    const fetchSpy = answerWith(() => exaResponse({ output: exaResults() }));
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    await run();

    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(timeoutSpy).toHaveBeenCalledWith(20_000);
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.providerOptions.gateway).toEqual({
      disallowPromptTraining: true,
    });
    expect(body.toolChoice).toEqual({ type: "required" });
    expect(body.maxOutputTokens).toBe(1500);
    expect(body.tools).toEqual([
      expect.objectContaining({
        id: "gateway.exa_search",
        args: { type: "instant", numResults: 5 },
      }),
    ]);
  });

  it("does not retry a failed request", async () => {
    const fetchSpy = answerWith(() =>
      Response.json({ error: { message: "busy" } }, { status: 500 })
    );

    await expect(run()).rejects.toThrow();

    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("returns the results and what the gateway says they cost", async () => {
    answerWith(() =>
      exaResponse({
        output: exaResults({ url: "https://a.example" }),
        gateway: { cost: "0", marketCost: "0.0049" },
      })
    );

    const { results, costUsd } = await run();

    expect(results).toHaveLength(1);
    expect(costUsd).toBe(0.0049);
  });

  it("returns a null cost when the gateway does not say", async () => {
    answerWith(() => exaResponse({ output: exaResults(), gateway: {} }));

    await expect(run()).resolves.toMatchObject({ costUsd: null });
  });

  it.each([
    ["a tool-error part", true],
    ["an error object as the output", false],
  ])("fails on %s", async (_name, isError) => {
    answerWith(() =>
      exaResponse({
        output: { error: "rate_limit", message: "slow down" },
        isError,
      })
    );

    await expect(run()).rejects.toMatchObject({
      name: "LookupError",
      code: "tool_error",
    });
  });

  it.each([true, false])(
    "keeps the kind and status of a tool error, not its message (%s)",
    async (isError) => {
      answerWith(() =>
        exaResponse({
          output: {
            error: "rate_limit",
            statusCode: 429,
            message: "secret detail",
          },
          isError,
        })
      );

      const error = await run().catch((reason: unknown) => reason);

      expect(describeLookupError(error)).toEqual({
        errorName: "LookupError",
        code: "tool_error",
        toolError: "rate_limit",
        statusCode: 429,
      });
      expect(JSON.stringify(error)).not.toContain("secret detail");
    }
  );

  it("fails when the tool gave no result", async () => {
    answerWith(() =>
      Response.json({
        content: [
          {
            type: "tool-call",
            toolCallId: "1",
            toolName: "exa_search",
            input: "{}",
            providerExecuted: true,
          },
        ],
        finishReason: { unified: "stop" },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      })
    );

    await expect(run()).rejects.toBeInstanceOf(LookupError);
  });

  it("aborts with the turn's signal", async () => {
    const stop = new AbortController();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        })
    );

    const pending = run(stop.signal);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    stop.abort(new DOMException("user-stop", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
