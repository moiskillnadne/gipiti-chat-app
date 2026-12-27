import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatCurrency } from "@/lib/billing/money";
import {
  checkPublicApiAccountRateLimit,
  checkPublicApiKeyRateLimit,
  checkPublicApiUnknownKeyIpLimit,
} from "@/server/http/rate-limit";
import {
  catalogOf,
  PLAIN_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";
import { GatewayCredentialError } from "@/server/integrations/ai-gateway/gateway-credential";
import {
  type GatewayHttpClient,
  GatewayNetworkError,
} from "@/server/integrations/ai-gateway/gateway-http";
import { getApiPaymentProgress } from "@/server/modules/api-keys/get-api-payment-progress";
import { generateApiKey } from "@/server/modules/api-keys/key-format";
import { chargeUsage, getBalance } from "@/server/modules/billing/balance";
import { authenticateApiKey } from "@/server/modules/public-api/authenticate-key";
import {
  CHAT_COMPLETIONS_ROUTE,
  CURSOR_CHAT_COMPLETIONS_ROUTE,
  RESPONSES_ROUTE,
} from "@/server/modules/public-api/generation-routes";
import {
  type GenerationDeps,
  handleGenerationRequest,
} from "@/server/modules/public-api/handle-generation";

import {
  CHAT_ANSWER,
  CHAT_STREAM_EVENTS,
  COST_USD,
  GENERATION_ID,
  RESPONSES_ANSWER,
  RESPONSES_STREAM_EVENTS,
  toSseBytes,
  WEB_SEARCH_COST_USD,
  WEB_SEARCH_RESPONSES_ANSWER,
} from "./gateway-fixtures";

vi.mock("@/server/http/rate-limit", () => ({
  checkPublicApiKeyRateLimit: vi.fn(),
  checkPublicApiAccountRateLimit: vi.fn(),
  checkPublicApiUnknownKeyIpLimit: vi.fn(),
  recordPublicApiUnknownKeyAttempt: vi.fn(),
  getRateLimitResetSeconds: () => 3,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock(
  "@/server/modules/public-api/authenticate-key",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/server/modules/public-api/authenticate-key")
    >()),
    authenticateApiKey: vi.fn(),
  })
);
vi.mock("@/server/modules/api-keys/get-api-payment-progress", () => ({
  getApiPaymentProgress: vi.fn().mockResolvedValue({
    paid: { amountMinor: 50_000, currencyCode: "RUB" },
    required: { amountMinor: 50_000, currencyCode: "RUB" },
    isMet: true,
  }),
}));
vi.mock("@/server/modules/public-api/record-key-use", () => ({
  recordApiKeyUse: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({
  chargeUsage: vi.fn(),
  getBalance: vi.fn(),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn().mockResolvedValue(2),
}));

const COST_LEAK = /provider_metadata|gateway_cost|market_cost|"cost"|is_byok/;
const noop = (): void => {
  // Replaced by the test once it has a gate to open.
};
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const KEY_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const { secret: SECRET } = generateApiKey();
const ALLOWED = { success: true, remaining: 10, reset: 1_030_000 };
const SECRET_PROMPT = "my-private-prompt-text-8841";
const SECRET_ANSWER = "Привет, друг";

const catalog = catalogOf(PLAIN_ENTRY);

const priced = (id: string, webSearch?: string) => ({
  id,
  type: "language",
  pricing: {
    input: "0.000002",
    output: "0.00001",
    ...(webSearch ? { web_search: webSearch } : {}),
  },
});
const searchCatalog = catalogOf(
  priced("openai/gpt-6-luna", "10"),
  priced("openai/gpt-6-sol"),
  priced("spacexai/grok-4.7", "10")
);
const afterTasks: (() => Promise<void>)[] = [];

const budgetRelease = vi.fn();
const slotRelease = vi.fn();
const events: string[] = [];

const buildReservation = (budgetUsd = 1) => ({
  budgetUsd,
  heldMinor: 1000,
  currencyCode: "RUB",
  release: budgetRelease,
});

const forward = vi.fn();
const lookupGeneration = vi.fn();
const reserveBudget = vi.fn();
const acquireSlot = vi.fn();
const gateway: GatewayHttpClient = { forward, lookupGeneration };

const buildDeps = (
  overrides: Partial<GenerationDeps> = {}
): GenerationDeps => ({
  isEnabledForUser: vi.fn().mockResolvedValue(true),
  clientIp: "203.0.113.7",
  runAfterResponse: (task) => {
    afterTasks.push(task);
  },
  getCatalog: () => Promise.resolve(catalog),
  gateway,
  reserveBudget,
  acquireSlot,
  settleOptions: { sleep: () => Promise.resolve() },
  ...overrides,
});

const post = (
  body: unknown,
  route = CHAT_COMPLETIONS_ROUTE,
  deps = buildDeps()
) =>
  handleGenerationRequest(
    new Request("https://api.test/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${SECRET}`,
        "content-type": "application/json",
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    deps,
    route
  );

const chatBody = (extra: object = {}) => ({
  model: "sonnet-5.5",
  messages: [{ role: "user", content: SECRET_PROMPT }],
  ...extra,
});

const settleAfterResponse = async (): Promise<void> => {
  while (afterTasks.length > 0) {
    await afterTasks.shift()?.();
  }
};

const jsonUpstream = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const streamUpstream = (chunks: Uint8Array[]): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    }),
    {
      headers: {
        "content-type": "text/event-stream",
        "x-generation-id": GENERATION_ID,
      },
    }
  );

const forwardedBody = (): Record<string, unknown> =>
  JSON.parse(forward.mock.calls[0][0].body as string);

const loggedText = (): string =>
  [console.info, console.error, console.warn, console.log]
    .flatMap((spy) => vi.mocked(spy).mock.calls)
    .map((call) => JSON.stringify(call))
    .join("\n");

beforeEach(() => {
  afterTasks.length = 0;
  events.length = 0;
  vi.mocked(authenticateApiKey).mockResolvedValue({
    kind: "authenticated",
    userId: USER_ID,
    apiKey: {
      id: KEY_ID,
      userId: USER_ID,
      name: "Cursor",
      spendLimitMinor: null,
      shouldAnswerErrorsAsText: false,
    },
  });
  vi.mocked(checkPublicApiUnknownKeyIpLimit).mockResolvedValue(ALLOWED);
  vi.mocked(checkPublicApiKeyRateLimit).mockResolvedValue(ALLOWED);
  vi.mocked(checkPublicApiAccountRateLimit).mockResolvedValue(ALLOWED);
  budgetRelease.mockReset().mockImplementation(() => {
    events.push("release budget");

    return Promise.resolve();
  });
  slotRelease.mockReset().mockImplementation(() => {
    events.push("release slot");

    return Promise.resolve();
  });
  reserveBudget.mockReset().mockResolvedValue({
    kind: "reserved",
    reservation: buildReservation(),
  });
  acquireSlot.mockReset().mockResolvedValue({
    release: slotRelease,
    whenReleased: Promise.resolve(),
  });
  forward.mockReset();
  lookupGeneration.mockReset().mockResolvedValue(null);
  vi.mocked(chargeUsage)
    .mockReset()
    .mockImplementation(() => {
      events.push("charge");

      return Promise.resolve({
        amount: 77,
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: 0,
        transactionId: "t",
      });
    });
  vi.spyOn(console, "info").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.spyOn(console, "log").mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const expectNothingCharged = (): void => {
  // biome-ignore lint/suspicious/noMisplacedAssertion: shared assertion helper
  expect(chargeUsage).not.toHaveBeenCalled();
};

const expectHoldsReleasedOnce = (): void => {
  // biome-ignore lint/suspicious/noMisplacedAssertion: shared assertion helper
  expect(budgetRelease).toHaveBeenCalledTimes(1);
  // biome-ignore lint/suspicious/noMisplacedAssertion: shared assertion helper
  expect(slotRelease).toHaveBeenCalledTimes(1);
};

describe("a successful non-streamed request", () => {
  beforeEach(() => {
    forward.mockResolvedValue(jsonUpstream(CHAT_ANSWER));
  });

  it("forwards a body with the gateway model id, a lowered cap and no routing options", async () => {
    // Act
    await post(
      chatBody({
        max_tokens: 99_999_999,
        models: ["x/y"],
        providerOptions: { gateway: { order: ["a"] } },
      })
    );

    // Assert
    expect(forward.mock.calls[0][0].path).toBe("/v1/chat/completions");
    const upstream = forwardedBody();
    expect(upstream.model).toBe("anthropic/claude-sonnet-5.5");
    expect(upstream).not.toHaveProperty("models");
    // The client's own providerOptions is replaced by ours.
    expect(upstream.providerOptions).toEqual({
      gateway: { caching: "auto" },
    });
    // The budget of $1 at $0.00001 an output token pays for under 100 000.
    expect(upstream.max_tokens).toBeLessThan(100_000);
    expect(upstream.max_tokens).toBeGreaterThan(256);
  });

  it("sets max_tokens from the budget when the client gave no cap", async () => {
    // Act
    await post(chatBody());

    // Assert
    expect(forwardedBody().max_tokens).toBe(16_384);
  });

  it("answers with sanitised JSON, headers, and no cost fields", async () => {
    // Act
    const response = await post(chatBody());
    const text = await response.text();

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe(GENERATION_ID);
    expect(text).not.toMatch(COST_LEAK);
    expect(JSON.parse(text).choices[0].message.content).toBe(SECRET_ANSWER);
    expect(JSON.parse(text).usage.prompt_tokens).toBe(15);
  });

  it("charges the gateway's cost, then releases the hold, then the slot", async () => {
    // Act
    await post(chatBody());

    // Assert
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        usdCost: COST_USD,
        modelId: "sonnet-5.5",
        apiKeyId: KEY_ID,
        markup: 1.5,
        reference: { type: "gateway_generation", id: GENERATION_ID },
      })
    );
    expect(events).toEqual(["charge", "release budget", "release slot"]);
    expectHoldsReleasedOnce();
  });

  it("asks the budget for the worst case of the request and takes an api slot", async () => {
    // Act
    await post(chatBody({ max_tokens: 1000 }));

    // Assert
    expect(acquireSlot).toHaveBeenCalledWith({
      userId: USER_ID,
      kind: "api",
      ttlMs: 15 * 60 * 1000,
    });
    const input = reserveBudget.mock.calls[0][0];
    expect(input).toMatchObject({
      userId: USER_ID,
      apiKeyId: KEY_ID,
      keySpendLimitMinor: null,
    });
    expect(input.wantedUsd).toBeGreaterThan(input.minimumUsd);
    expect(input.minimumUsd).toBeGreaterThan(0);
  });

  it("logs the token counts of a plain answer", async () => {
    // Arrange
    forward.mockResolvedValue(
      jsonUpstream({
        ...CHAT_ANSWER,
        usage: {
          ...CHAT_ANSWER.usage,
          prompt_tokens: 5000,
          prompt_tokens_details: { cached_tokens: 4096 },
          cache_creation_input_tokens: 800,
        },
      })
    );

    // Act
    await post(chatBody());

    // Assert
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        inputTokens: 5000,
        cachedInputTokens: 4096,
        cacheWriteTokens: 800,
      })
    );
  });

  it("writes one log line with ids and cost and nothing of the content", async () => {
    // Act
    await post(chatBody());

    // Assert
    expect(console.info).toHaveBeenCalledTimes(1);
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        apiKeyId: KEY_ID,
        userId: USER_ID,
        modelId: "sonnet-5.5",
        route: "/v1/chat/completions",
        isStream: false,
        status: 200,
        costUsd: COST_USD,
        chargedMinor: 77,
        isEstimateCharged: false,
      })
    );
    const logged = loggedText();
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain(SECRET_PROMPT);
    expect(logged).not.toContain(SECRET_ANSWER);
    expect(logged.toLowerCase()).not.toContain("bearer");
  });

  it("answers first and settles after the response when the answer carries no cost", async () => {
    // Arrange
    forward.mockResolvedValue(
      jsonUpstream({
        id: GENERATION_ID,
        object: "chat.completion",
        choices: [{ index: 0, message: { role: "assistant", content: "x" } }],
      })
    );
    lookupGeneration.mockResolvedValue({ costUsd: 0.04 });

    let openGate: () => void = noop;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });

    // Act: the lookup's first wait does not end until the gate opens.
    const response = await post(
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ settleOptions: { sleep: () => gate } })
    );

    // Assert: answered, nothing charged or released yet.
    expect(response.status).toBe(200);
    expectNothingCharged();
    expect(budgetRelease).not.toHaveBeenCalled();
    openGate();
    await settleAfterResponse();
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.04 })
    );
    expectHoldsReleasedOnce();
  });
});

describe("the Responses and Cursor routes", () => {
  it("sends the Responses shape to /v1/responses with max_output_tokens", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream(RESPONSES_ANSWER));

    // Act
    const response = await post(
      { model: "sonnet-5.5", input: "hi" },
      RESPONSES_ROUTE
    );

    // Assert
    expect(forward.mock.calls[0][0].path).toBe("/v1/responses");
    expect(forwardedBody().max_output_tokens).toBe(16_384);
    expect(forwardedBody()).not.toHaveProperty("max_tokens");
    expect(JSON.stringify(await response.json())).not.toContain(
      "provider_metadata"
    );
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: COST_USD })
    );
  });

  it("sends the Cursor route to the Cursor path and detects a Responses-shaped body", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream(CHAT_ANSWER));

    // Act
    await post(
      { model: "sonnet-5.5", input: "hi" },
      CURSOR_CHAT_COMPLETIONS_ROUTE
    );

    // Assert
    expect(forward.mock.calls[0][0].path).toBe("/cursor/v1/chat/completions");
    expect(forwardedBody().max_output_tokens).toBe(16_384);
  });
});

describe("a streamed request", () => {
  it("relays the stream without the cost fields and charges after it ends", async () => {
    // Arrange
    forward.mockResolvedValue(streamUpstream([toSseBytes(CHAT_STREAM_EVENTS)]));

    // Act
    const response = await post(chatBody({ stream: true }));
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(response.headers.get("content-type")).toBe(
      "text/event-stream; charset=utf-8"
    );
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform"
    );
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(response.headers.get("x-request-id")).toBe(GENERATION_ID);
    expect(text).toContain("data: [DONE]");
    expect(text).not.toMatch(COST_LEAK);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: COST_USD, apiKeyId: KEY_ID })
    );
    expect(events).toEqual(["charge", "release budget", "release slot"]);
  });

  it("logs the token counts of the last chunk of a stream", async () => {
    // Arrange
    forward.mockResolvedValue(streamUpstream([toSseBytes(CHAT_STREAM_EVENTS)]));

    // Act
    const response = await post(chatBody({ stream: true }));
    await response.text();
    await settleAfterResponse();

    // Assert: the fixture's usage carries 15 prompt tokens and no cache.
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        inputTokens: 15,
        cachedInputTokens: null,
        cacheWriteTokens: null,
      })
    );
  });

  it("keeps reading the upstream and charges when the client cancels", async () => {
    // Arrange: the upstream delivers its chunks late, after the cancel.
    const chunks = CHAT_STREAM_EVENTS.map((event) => toSseBytes([event]));
    let pulled = 0;
    const upstreamBody = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        controller.enqueue(chunks[pulled]);
        pulled += 1;
        if (pulled === chunks.length) {
          controller.close();
        }
      },
    });
    forward.mockResolvedValue(
      new Response(upstreamBody, {
        headers: { "content-type": "text/event-stream" },
      })
    );

    // Act
    const response = await post(chatBody({ stream: true }));
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    await settleAfterResponse();

    // Assert
    expect(pulled).toBe(chunks.length);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: COST_USD })
    );
    expectHoldsReleasedOnce();
  });

  it("looks the cost up when the upstream breaks before the cost chunk", async () => {
    // Arrange
    let step = 0;
    forward.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            step += 1;
            if (step === 1) {
              controller.enqueue(
                toSseBytes([CHAT_STREAM_EVENTS[0], CHAT_STREAM_EVENTS[1]])
              );
            } else {
              controller.error(new Error("socket hang up"));
            }
          },
        }),
        { headers: { "content-type": "text/event-stream" } }
      )
    );
    lookupGeneration.mockResolvedValue({ costUsd: 0.07 });

    // Act
    const response = await post(chatBody({ stream: true }));
    await expect(response.text()).rejects.toThrow();
    await settleAfterResponse();

    // Assert
    expect(lookupGeneration).toHaveBeenCalledWith(GENERATION_ID);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.07 })
    );
    expectHoldsReleasedOnce();
  });
});

describe("a non-streamed answer the gateway generated but we cannot read", () => {
  it("looks the cost up by the id of the x-generation-id header", async () => {
    // Arrange
    forward.mockResolvedValue(
      new Response("<html>not json</html>", {
        headers: {
          "content-type": "application/json",
          "x-generation-id": GENERATION_ID,
        },
      })
    );
    lookupGeneration.mockResolvedValue({ costUsd: 0.03 });

    // Act
    const response = await post(chatBody());
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    expect(lookupGeneration).toHaveBeenCalledWith(GENERATION_ID);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.03 })
    );
  });
});

describe("a non-streamed answer whose body stalls", () => {
  const stalledBody = (headers: Record<string, string>) => {
    let isCancelled = false;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"id":'));
        },
        cancel() {
          isCancelled = true;
        },
      }),
      { headers: { "content-type": "application/json", ...headers } }
    );

    return { response, cancelled: () => isCancelled };
  };

  it("cancels the body at the deadline, answers 502 and looks the cost up by the header's id", async () => {
    // Arrange
    const { response: upstream, cancelled } = stalledBody({
      "x-generation-id": GENERATION_ID,
    });
    forward.mockResolvedValue(upstream);
    lookupGeneration.mockResolvedValue({ costUsd: 0.08 });

    // Act
    const response = await post(chatBody(), CHAT_COMPLETIONS_ROUTE, {
      ...buildDeps(),
      streamLimits: { deadlineMs: 60 },
    });
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("upstream_error");
    expect(cancelled()).toBe(true);
    expect(lookupGeneration).toHaveBeenCalledWith(GENERATION_ID);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.08 })
    );
    expectHoldsReleasedOnce();
  });

  it("charges the reserved budget without a retry when there is no id", async () => {
    // Arrange
    forward.mockResolvedValue(stalledBody({}).response);
    vi.mocked(chargeUsage).mockReset().mockRejectedValue(new Error("db down"));

    // Act
    await post(chatBody(), CHAT_COMPLETIONS_ROUTE, {
      ...buildDeps(),
      streamLimits: { deadlineMs: 60 },
    });
    await settleAfterResponse();

    // Assert
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.objectContaining({ reason: "timeout" })
    );
    expect(chargeUsage).toHaveBeenCalledOnce();
  });
});

describe("a streamed request that does not end by itself", () => {
  const LIMITS = { deadlineMs: 80 };

  /** A body that sends `events` and then neither ends nor errors. */
  const stallingUpstream = (
    initialChunks: Uint8Array[],
    headers: Record<string, string> = {}
  ): { response: Response; cancelled: () => boolean } => {
    let isCancelled = false;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of initialChunks) {
            controller.enqueue(chunk);
          }
        },
        cancel() {
          isCancelled = true;
        },
      }),
      { headers: { "content-type": "text/event-stream", ...headers } }
    );

    return { response, cancelled: () => isCancelled };
  };

  it("seeds the generation id from the header and looks the cost up when the body has none", async () => {
    // Arrange: nothing in the stream names the generation or its cost.
    const { response: upstream } = stallingUpstream(
      [new TextEncoder().encode('data: {"choices":[{"delta":{}}]}\n\n')],
      { "x-generation-id": GENERATION_ID }
    );
    forward.mockResolvedValue(upstream);
    lookupGeneration.mockResolvedValue({ costUsd: 0.09 });

    // Act
    const response = await post(
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      {
        ...buildDeps(),
        streamLimits: LIMITS,
      }
    );
    await response.text();
    await settleAfterResponse();

    // Assert
    expect(lookupGeneration).toHaveBeenCalledWith(GENERATION_ID);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        usdCost: 0.09,
        reference: { type: "gateway_generation", id: GENERATION_ID },
      })
    );
  });

  it("ends at the deadline of a silent upstream, cancels it, closes the client and settles", async () => {
    // Arrange
    const { response: upstream, cancelled } = stallingUpstream(
      [toSseBytes([CHAT_STREAM_EVENTS[0]])],
      { "x-generation-id": GENERATION_ID }
    );
    forward.mockResolvedValue(upstream);
    lookupGeneration.mockResolvedValue({ costUsd: 0.05 });

    // Act
    const response = await post(
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      {
        ...buildDeps(),
        streamLimits: LIMITS,
      }
    );
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(text).not.toContain("[DONE]");
    expect(cancelled()).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] stream stopped",
      expect.objectContaining({ reason: "deadline", apiKeyId: KEY_ID })
    );
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.05 })
    );
    expectHoldsReleasedOnce();
  });

  it("does not cut an upstream that stays silent for a while before its last events", async () => {
    // Arrange: 150 ms of silence, longer than the old idle timeout would allow.
    const chunks = CHAT_STREAM_EVENTS.map((event) => toSseBytes([event]));
    let pulled = 0;
    forward.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (pulled === 1) {
              await new Promise((resolve) => setTimeout(resolve, 150));
            }
            controller.enqueue(chunks[pulled]);
            pulled += 1;
            if (pulled === chunks.length) {
              controller.close();
            }
          },
        }),
        { headers: { "content-type": "text/event-stream" } }
      )
    );

    // Act
    const response = await post(
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      { ...buildDeps(), streamLimits: { deadlineMs: 5000 } }
    );
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(text).toContain("[DONE]");
    expect(console.error).not.toHaveBeenCalledWith(
      "[public-api] stream stopped",
      expect.anything()
    );
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: COST_USD })
    );
  });

  it("ends at the overall deadline even while bytes keep arriving", async () => {
    // Arrange: a byte every 10 ms, for ever.
    let isCancelled = false;
    forward.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          async pull(controller) {
            await new Promise((resolve) => setTimeout(resolve, 10));
            controller.enqueue(new TextEncoder().encode(": keep-alive\n\n"));
          },
          cancel() {
            isCancelled = true;
          },
        }),
        {
          headers: {
            "content-type": "text/event-stream",
            "x-generation-id": GENERATION_ID,
          },
        }
      )
    );
    lookupGeneration.mockResolvedValue({ costUsd: 0.06 });

    // Act
    const response = await post(
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      {
        ...buildDeps(),
        streamLimits: { deadlineMs: 80 },
      }
    );
    await response.text();
    await settleAfterResponse();

    // Assert
    expect(isCancelled).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] stream stopped",
      expect.objectContaining({ reason: "deadline" })
    );
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.06 })
    );
  });

  it("charges the reserved budget for a timeout when no cost can be found", async () => {
    // Arrange: no header, no id in the stream.
    const { response: upstream } = stallingUpstream([]);
    forward.mockResolvedValue(upstream);

    // Act
    const response = await post(
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      {
        ...buildDeps(),
        streamLimits: LIMITS,
      }
    );
    await response.text();
    await settleAfterResponse();

    // Assert
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 1 })
    );
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.objectContaining({ reason: "timeout" })
    );
  });

  it("lowers the stream deadline by the time the forward took", async () => {
    // Arrange: the forward "took" 900 ms of a 1 s deadline.
    let nowMs = 0;
    forward.mockImplementation(() => {
      nowMs += 900;

      return Promise.resolve(
        stallingUpstream([], { "x-generation-id": GENERATION_ID }).response
      );
    });
    lookupGeneration.mockResolvedValue({ costUsd: 0.02 });
    const startedAt = Date.now();

    // Act
    const response = await post(
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      {
        ...buildDeps(),
        nowMs: () => nowMs,
        streamLimits: { deadlineMs: 1000 },
      }
    );
    await response.text();
    await settleAfterResponse();

    // Assert: it stopped after about 100 ms, not 1 s or 10 s.
    expect(Date.now() - startedAt).toBeLessThan(800);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] stream stopped",
      expect.objectContaining({ reason: "deadline" })
    );
  });

  it("drops an event that overflows the buffer and settles from the header's id", async () => {
    // Arrange: a first event, then one that never ends and outgrows 24 MB.
    const big = new Uint8Array(1024 * 1024).fill(120);
    let sent = 0;
    let isCancelled = false;
    forward.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent === 0) {
              controller.enqueue(toSseBytes([CHAT_STREAM_EVENTS[0]]));
            } else if (sent === 1) {
              controller.enqueue(
                new TextEncoder().encode('data: {"cost":"9",')
              );
            } else {
              controller.enqueue(big);
            }
            sent += 1;
          },
          cancel() {
            isCancelled = true;
          },
        }),
        {
          headers: {
            "content-type": "text/event-stream",
            "x-generation-id": GENERATION_ID,
          },
        }
      )
    );
    lookupGeneration.mockResolvedValue({ costUsd: 0.04 });

    // Act
    const response = await post(chatBody({ stream: true }));
    const text = await response.text();
    await settleAfterResponse();

    // Assert: only the complete first event reached the client.
    expect(text).not.toContain("xxxx");
    expect(text).not.toContain('"cost"');
    expect(isCancelled).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] stream stopped",
      expect.objectContaining({ reason: "overflow" })
    );
    expect(lookupGeneration).toHaveBeenCalledWith(GENERATION_ID);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.04 })
    );
  });
});

describe("refusals before anything is forwarded", () => {
  it("returns the authentication refusal and takes nothing", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue({ kind: "unknown" });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(401);
    expect(acquireSlot).not.toHaveBeenCalled();
    expect(forward).not.toHaveBeenCalled();
  });

  it("answers 403 purchase_required with the paid amount for an owner under the threshold and takes nothing", async () => {
    // Arrange
    vi.mocked(getApiPaymentProgress).mockResolvedValueOnce({
      paid: { amountMinor: 500, currencyCode: "RUB" },
      required: { amountMinor: 50_000, currencyCode: "RUB" },
      isMet: false,
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(403);
    const { error } = await response.json();
    expect(error.code).toBe("purchase_required");
    // Intl puts a no-break space before the sign.
    const paidText = formatCurrency(500, "RUB");
    expect(error.message).toContain(`Оплачено: ${paidText}`);
    expect(error.message).toContain(`Paid: ${paidText}`);
    expect(acquireSlot).not.toHaveBeenCalled();
    expect(forward).not.toHaveBeenCalled();
  });

  it.each([
    ["revoked", 401, "api_key_revoked"],
    ["expired", 401, "api_key_expired"],
    ["disabled", 403, "api_disabled"],
    ["email_not_verified", 403, "email_not_verified"],
  ] as const)(
    "logs whose key it was when a %s key is refused",
    async (kind, status, code) => {
      // Arrange
      vi.mocked(authenticateApiKey).mockResolvedValue({
        kind,
        apiKeyId: KEY_ID,
        userId: USER_ID,
        shouldAnswerErrorsAsText: false,
        revokedReason: null,
      });

      // Act
      const response = await post(chatBody());

      // Assert
      expect(response.status).toBe(status);
      expect(console.warn).toHaveBeenCalledWith(
        "[public-api] request",
        expect.objectContaining({
          status,
          errorCode: code,
          apiKeyId: KEY_ID,
          userId: USER_ID,
        })
      );
    }
  );

  it("logs the key and its owner when the owner is under the payment threshold", async () => {
    // Arrange
    vi.mocked(getApiPaymentProgress).mockResolvedValueOnce({
      paid: { amountMinor: 500, currencyCode: "RUB" },
      required: { amountMinor: 50_000, currencyCode: "RUB" },
      isMet: false,
    });

    // Act
    await post(chatBody());

    // Assert
    expect(console.warn).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 403,
        errorCode: "purchase_required",
        apiKeyId: KEY_ID,
        userId: USER_ID,
      })
    );
  });

  it("logs no ids for an unknown key", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue({ kind: "unknown" });

    // Act
    await post(chatBody());

    // Assert
    expect(console.warn).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 401,
        errorCode: "invalid_api_key",
        apiKeyId: null,
        userId: null,
      })
    );
  });

  it.each([
    ["invalid JSON", "{nope", 400, "invalid_json"],
    ["a missing model", "{}", 400, "invalid_request"],
  ])(
    "answers %s with %s before a slot is taken",
    async (_name, body, status, code) => {
      // Act
      const response = await post(body);

      // Assert
      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
      expect(acquireSlot).not.toHaveBeenCalled();
    }
  );

  it("answers 413 for a body over 4 MB", async () => {
    // Act
    const response = await post(
      chatBody({ padding: "a".repeat(4 * 1024 * 1024) })
    );

    // Assert
    expect(response.status).toBe(413);
    expect(forward).not.toHaveBeenCalled();
  });

  it("answers 404 model_not_found for an unknown model", async () => {
    // Act
    const response = await post(chatBody({ model: "no-such-model" }));

    // Assert
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("model_not_found");
    expect(acquireSlot).not.toHaveBeenCalled();
  });

  it("answers 400 model_not_supported for a model of the app that is not offered", async () => {
    // Act: a known registry model with no entry in this catalog.
    const response = await post(chatBody({ model: "grok-4.7" }));

    // Assert
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("model_not_supported");
    expect(forward).not.toHaveBeenCalled();
  });

  it("answers 503 when there is no catalog", async () => {
    // Act
    const response = await post(
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ getCatalog: () => Promise.resolve(null) })
    );

    // Assert
    expect(response.status).toBe(503);
  });

  it("refuses background requests", async () => {
    // Act
    const response = await post(
      { model: "sonnet-5.5", input: "x", background: true },
      RESPONSES_ROUTE
    );

    // Assert
    expect(response.status).toBe(400);
    expect((await response.json()).error.param).toBe("background");
  });

  it.each([
    ["max_tokens 0", { max_tokens: 0 }],
    ["max_tokens 1.5", { max_tokens: 1.5 }],
    ["n 9", { n: 9 }],
  ])("answers 400 for %s", async (_name, extra) => {
    // Act
    const response = await post(chatBody(extra));

    // Assert
    expect(response.status).toBe(400);
    expect(acquireSlot).not.toHaveBeenCalled();
  });

  it("answers 429 with Retry-After 5 when no api slot is free", async () => {
    // Arrange
    acquireSlot.mockResolvedValue(null);

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("5");
    expect((await response.json()).error.code).toBe(
      "concurrency_limit_exceeded"
    );
    expect(reserveBudget).not.toHaveBeenCalled();
  });
});

describe("reserving the budget", () => {
  it.each([
    [{ kind: "no_balance" }, 402, "insufficient_balance", undefined],
    [
      {
        kind: "insufficient_balance",
        availableMinor: 1,
        requiredMinor: 2,
        currencyCode: "RUB",
      },
      402,
      "insufficient_balance",
      undefined,
    ],
    [
      {
        kind: "key_limit_reached",
        limitMinor: 1,
        spentMinor: 1,
        currencyCode: "RUB",
      },
      402,
      "key_spend_limit_reached",
      undefined,
    ],
    [{ kind: "pricing_unavailable" }, 503, "service_unavailable", undefined],
    [{ kind: "unavailable" }, 503, "service_unavailable", undefined],
    [{ kind: "contended" }, 429, "rate_limit_exceeded", "1"],
  ])(
    "maps %j to %s %s and releases the slot",
    async (result, status, code, retryAfter) => {
      // Arrange
      reserveBudget.mockResolvedValue(result);

      // Act
      const response = await post(chatBody());

      // Assert
      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
      expect(response.headers.get("retry-after")).toBe(retryAfter ?? null);
      expect(forward).not.toHaveBeenCalled();
      expect(slotRelease).toHaveBeenCalledTimes(1);
      expectNothingCharged();
    }
  );

  it("mentions where to top up in the 402 message", async () => {
    // Arrange
    reserveBudget.mockResolvedValue({ kind: "no_balance" });

    // Act
    const response = await post(chatBody());

    // Assert
    expect((await response.json()).error.message).toContain(
      "https://gipiti.ru/account"
    );
  });

  it("refuses with 402 and releases both when the budget cannot pay the minimum output", async () => {
    // Arrange: a budget of a hair above the input only.
    reserveBudget.mockResolvedValue({
      kind: "reserved",
      reservation: buildReservation(0.000_001),
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(402);
    expect(forward).not.toHaveBeenCalled();
    expectHoldsReleasedOnce();
  });

  it("lowers the cap to what a small budget pays for", async () => {
    // Arrange: $0.005 at $0.00001 an output token is under 500 tokens.
    reserveBudget.mockResolvedValue({
      kind: "reserved",
      reservation: buildReservation(0.005),
    });
    forward.mockResolvedValue(jsonUpstream(CHAT_ANSWER));

    // Act
    await post(chatBody({ max_tokens: 4000 }));

    // Assert
    const cap = forwardedBody().max_tokens as number;
    expect(cap).toBeGreaterThanOrEqual(256);
    expect(cap).toBeLessThan(500);
  });

  it("releases the slot when reserving throws and answers 500", async () => {
    // Arrange
    reserveBudget.mockRejectedValue(new Error("db down"));

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(500);
    expect(slotRelease).toHaveBeenCalledTimes(1);
    expect(budgetRelease).not.toHaveBeenCalled();
    expect(loggedText()).not.toContain(SECRET_PROMPT);
  });
});

describe("the gateway's refusals", () => {
  it.each([400, 404, 413, 422])(
    "passes an upstream %s through with no charge",
    async (status) => {
      // Arrange
      forward.mockResolvedValue(
        jsonUpstream(
          { error: { message: "bad", type: "invalid_request_error" } },
          status
        )
      );

      // Act
      const response = await post(chatBody());

      // Assert
      expect(response.status).toBe(status);
      expect((await response.json()).error.message).toBe("bad");
      expectNothingCharged();
      expectHoldsReleasedOnce();
    }
  );

  it.each([401, 402, 403, 500, 502, 503])(
    "answers 502 for an upstream %s and shows nothing of it",
    async (status) => {
      // Arrange
      forward.mockResolvedValue(
        jsonUpstream({ error: { message: "gateway secret detail" } }, status)
      );

      // Act
      const response = await post(chatBody());
      const text = await response.text();

      // Assert
      expect(response.status).toBe(502);
      expect(text).not.toContain("gateway secret detail");
      expectNothingCharged();
      expectHoldsReleasedOnce();
      expect(loggedText()).not.toContain("gateway secret detail");
    }
  );

  it("answers 503 with Retry-After for an upstream 429", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream({ error: {} }, 429));

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expectNothingCharged();
    expectHoldsReleasedOnce();
  });

  it("answers 502 and charges nothing when the request was never sent", async () => {
    // Arrange
    forward.mockRejectedValue(
      new GatewayNetworkError("network", { isRequestSent: false })
    );

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(502);
    expectNothingCharged();
    expectHoldsReleasedOnce();
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] gateway unreachable",
      expect.objectContaining({ apiKeyId: KEY_ID })
    );
  });

  it("answers 502 and charges the reserved budget when the headers time out", async () => {
    // Arrange
    forward.mockRejectedValue(new GatewayNetworkError("timeout"));

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("upstream_error");
    expect(chargeUsage).toHaveBeenCalledOnce();
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 1, apiKeyId: KEY_ID, userId: USER_ID })
    );
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.objectContaining({ reason: "timeout", fallbackUsd: 1 })
    );
    expect(events).toEqual(["charge", "release budget", "release slot"]);
    expect(lookupGeneration).not.toHaveBeenCalled();
  });

  it("answers 502, charges nothing and logs loudly for another failure after the send", async () => {
    // Arrange
    forward.mockRejectedValue(new GatewayNetworkError("network"));

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(502);
    expectNothingCharged();
    expectHoldsReleasedOnce();
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] upstream failed after send, not charged",
      {
        apiKeyId: KEY_ID,
        userId: USER_ID,
        modelId: "sonnet-5.5",
        reason: "network",
      }
    );
  });

  it("answers 503 when there is no gateway credential", async () => {
    // Arrange
    forward.mockRejectedValue(new GatewayCredentialError());

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(503);
    expectNothingCharged();
    expectHoldsReleasedOnce();
  });

  it("releases and answers 500 on an unexpected error from the gateway client", async () => {
    // Arrange
    forward.mockRejectedValue(new TypeError("boom"));

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(500);
    expectNothingCharged();
    expectHoldsReleasedOnce();
  });

  it("charges the estimate and answers 502 when a 2xx answer cannot be read", async () => {
    // Arrange
    forward.mockResolvedValue(
      new Response("<html>", {
        headers: { "content-type": "application/json" },
      })
    );

    // Act
    const response = await post(chatBody());
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 1 })
    );
    expectHoldsReleasedOnce();
  });
});

describe("what never reaches a log", () => {
  it("keeps the key, headers and bodies out of every console call on the failure paths", async () => {
    // Arrange
    forward.mockResolvedValue(
      jsonUpstream({ error: { message: SECRET_ANSWER } }, 500)
    );

    // Act
    await post(chatBody());
    forward.mockRejectedValue(new GatewayNetworkError("network"));
    await post(chatBody());

    // Assert
    const logged = loggedText();
    for (const secret of [SECRET, SECRET_PROMPT, SECRET_ANSWER]) {
      expect(logged).not.toContain(secret);
    }
    expect(logged.toLowerCase()).not.toContain("authorization");
  });
});

describe("the log line of a refusal", () => {
  it("logs a refused hosted tool as a warning with its field and type", async () => {
    // Act
    const response = await post(
      chatBody({
        tools: [
          { type: "function", function: { name: "f" } },
          { type: "web_search" },
        ],
      })
    );

    // Assert
    expect(response.status).toBe(400);
    expect(console.info).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 400,
        errorCode: "invalid_request",
        errorParam: "tools[1]",
        errorSource: "api",
        refusedToolType: "web_search",
      })
    );
    expect(loggedText()).not.toContain(SECRET_PROMPT);
  });

  it("logs the code and field of a gateway refusal that is passed through", async () => {
    // Arrange
    forward.mockResolvedValue(
      jsonUpstream(
        {
          error: {
            message: SECRET_ANSWER,
            type: "invalid_request_error",
            code: "invalid_value",
            param: "tools.0.type",
          },
        },
        400
      )
    );

    // Act
    await post(chatBody());

    // Assert
    expect(console.warn).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 400,
        errorCode: "invalid_value",
        errorParam: "tools.0.type",
        errorSource: "gateway",
        refusedToolType: null,
      })
    );
    expect(loggedText()).not.toContain(SECRET_ANSWER);
  });

  it("logs a hidden gateway failure as an error", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream({ error: { message: "x" } }, 503));

    // Act
    await post(chatBody());

    // Assert
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 502,
        errorCode: "upstream_error",
        errorSource: "gateway",
      })
    );
  });

  it("leaves the error fields empty on a success", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream(CHAT_ANSWER));

    // Act
    await post(chatBody());

    // Assert
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 200,
        errorCode: null,
        errorParam: null,
        errorSource: null,
        refusedToolType: null,
      })
    );
  });
});

describe("unrecognized tool types in the log line", () => {
  beforeEach(() => {
    forward.mockResolvedValue(jsonUpstream(CHAT_ANSWER));
  });

  it("logs a passed tool type outside the known set, lower-cased", async () => {
    // Act
    await post(
      chatBody({
        tools: [
          { type: "function", function: { name: "f" } },
          { type: "Foo_Tool" },
        ],
      })
    );

    // Assert
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({ unrecognizedToolTypes: ["foo_tool"] })
    );
  });

  it("leaves the field out when every tool is known", async () => {
    // Act
    await post(
      chatBody({ tools: [{ type: "function", function: { name: "f" } }] })
    );

    // Assert
    const [, fields] = vi.mocked(console.info).mock.calls[0];
    expect(fields).not.toHaveProperty("unrecognizedToolTypes");
  });
});

describe("hosted web search on Responses", () => {
  const searchBody = (model = "gpt-6-luna", extra: object = {}) => ({
    model,
    input: "weather in Moscow?",
    tools: [{ type: "web_search" }],
    ...extra,
  });
  const postSearch = (
    body: object,
    route = RESPONSES_ROUTE
  ): Promise<Response> =>
    post(
      body,
      route,
      buildDeps({ getCatalog: () => Promise.resolve(searchCatalog) })
    );

  it("forwards max_tool_calls, charges the reported cost once and logs the search count", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream(WEB_SEARCH_RESPONSES_ANSWER));

    // Act
    const response = await postSearch(searchBody());
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(200);
    const upstream = forwardedBody();
    expect(upstream.max_tool_calls).toBe(3);
    expect(upstream.tools).toEqual([{ type: "web_search" }]);
    expect(upstream.model).toBe("openai/gpt-6-luna");
    expect(chargeUsage).toHaveBeenCalledTimes(1);
    expect(chargeUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: WEB_SEARCH_COST_USD })
    );
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({ webSearchCalls: 1, status: 200 })
    );
    const text = JSON.stringify(await response.json());
    expect(text).not.toContain("billableWebSearchCalls");
    expect(text).toContain("web_search_call");
    expectHoldsReleasedOnce();
  });

  it("lowers max_tool_calls to the client's value", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream(WEB_SEARCH_RESPONSES_ANSWER));

    // Act
    await postSearch(searchBody("gpt-6-luna", { max_tool_calls: 1 }));

    // Assert
    expect(forwardedBody().max_tool_calls).toBe(1);
  });

  it("holds the searches in the budget", async () => {
    // Arrange
    forward.mockResolvedValue(jsonUpstream(WEB_SEARCH_RESPONSES_ANSWER));

    // Act
    await postSearch(searchBody());

    // Assert
    const input = reserveBudget.mock.calls[0][0];
    const onePrice = 0.01 + 24_000 * 0.000_002;
    expect(input.wantedUsd - input.minimumUsd).toBeGreaterThan(
      2 * onePrice - 1e-9
    );
  });

  it("logs the search count of a streamed answer", async () => {
    // Arrange
    const searchEvents = RESPONSES_STREAM_EVENTS.map((event) =>
      event.replace(
        '"cost":"0.00015853"',
        '"cost":"0.00015853","billableWebSearchCalls":1'
      )
    );
    forward.mockResolvedValue(streamUpstream([toSseBytes(searchEvents)]));

    // Act
    const response = await postSearch(
      searchBody("gpt-6-luna", { stream: true })
    );
    await response.text();
    await settleAfterResponse();

    // Assert
    expect(console.info).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({ webSearchCalls: 1 })
    );
  });

  it.each([
    ["a non-OpenAI model", "grok-4.7", RESPONSES_ROUTE],
    ["the chat route", "gpt-6-luna", CHAT_COMPLETIONS_ROUTE],
    ["the Cursor route", "gpt-6-luna", CURSOR_CHAT_COMPLETIONS_ROUTE],
  ])(
    "refuses web_search for %s with nothing held",
    async (_name, model, route) => {
      // Act
      const response = await postSearch(searchBody(model), route);

      // Assert
      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.param).toBe("tools[0]");
      expect(error.message).toContain("OpenAI");
      expect(acquireSlot).not.toHaveBeenCalled();
      expect(reserveBudget).not.toHaveBeenCalled();
      expect(forward).not.toHaveBeenCalled();
      expect(console.warn).toHaveBeenCalledWith(
        "[public-api] request",
        expect.objectContaining({ refusedToolType: "web_search" })
      );
    }
  );

  it("refuses web_search for an OpenAI model without a search price with its own text", async () => {
    // Act
    const response = await postSearch(searchBody("gpt-6-sol"));

    // Assert
    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.message).toContain(
      "Web search is not available for this model"
    );
    expect(reserveBudget).not.toHaveBeenCalled();
  });

  it("refuses a max_tool_calls that is not a positive integer", async () => {
    // Act
    const response = await postSearch(
      searchBody("gpt-6-luna", { max_tool_calls: 0 })
    );

    // Assert
    expect(response.status).toBe(400);
    expect((await response.json()).error.param).toBe("max_tool_calls");
    expect(reserveBudget).not.toHaveBeenCalled();
  });

  it("refuses with 402 when one search does not fit the budget", async () => {
    // Arrange
    reserveBudget.mockResolvedValue({
      kind: "reserved",
      reservation: buildReservation(0.01),
    });

    // Act
    const response = await postSearch(searchBody());

    // Assert
    expect(response.status).toBe(402);
    expect(forward).not.toHaveBeenCalled();
    expectHoldsReleasedOnce();
  });
});

describe("a key with errors as answer on", () => {
  const authenticatedWithOption = (overrides: object = {}) => ({
    kind: "authenticated" as const,
    userId: USER_ID,
    apiKey: {
      id: KEY_ID,
      userId: USER_ID,
      name: "Cursor",
      spendLimitMinor: null,
      shouldAnswerErrorsAsText: true,
      ...overrides,
    },
  });

  const refusedKey = (
    kind: "revoked" | "expired" | "disabled" | "email_not_verified",
    revokedReason: string | null = null
  ) =>
    ({
      kind,
      shouldAnswerErrorsAsText: true,
      revokedReason,
    }) as unknown as Awaited<ReturnType<typeof authenticateApiKey>>;

  const answerText = async (response: Response): Promise<string> =>
    (await response.json()).choices[0].message.content;

  const expectNoRequestContent = (text: string): void => {
    // biome-ignore lint/suspicious/noMisplacedAssertion: shared assertion helper
    expect(text).not.toContain(SECRET_PROMPT);
    // biome-ignore lint/suspicious/noMisplacedAssertion: shared assertion helper
    expect(text).not.toContain("Cursor");
  };

  beforeEach(() => {
    vi.mocked(authenticateApiKey).mockResolvedValue(authenticatedWithOption());
    vi.mocked(getBalance).mockResolvedValue({
      currencyCode: "RUB",
      subscriptionAmount: 0,
      topupAmount: -1240,
      total: -1240,
    });
  });

  it.each([
    ["revoked", "logout_all", "api_key_revoked", "выйти на всех устройствах"],
    ["revoked", "password_reset", "api_key_revoked", "после сброса пароля"],
    ["revoked", "user", "api_key_revoked", "вручную"],
    ["expired", null, "api_key_expired", "https://gipiti.ru/account/api-keys"],
    ["disabled", null, "api_disabled", "https://gipiti.ru"],
    [
      "email_not_verified",
      null,
      "email_not_verified",
      "https://gipiti.ru/subscription/verify-email",
    ],
  ] as const)(
    "answers a %s key (%s) with 200 and the reason, before anything is taken",
    async (kind, reason, code, expectedText) => {
      // Arrange
      vi.mocked(authenticateApiKey).mockResolvedValue(refusedKey(kind, reason));

      // Act
      const response = await post(chatBody());

      // Assert
      expect(response.status).toBe(200);
      expect(response.headers.get("x-gipiti-error-code")).toBe(code);
      const text = await answerText(response);
      expect(text).toContain(expectedText);
      expect(text).toContain("\n\n");
      expectNoRequestContent(text);
      expect(acquireSlot).not.toHaveBeenCalled();
      expect(forward).not.toHaveBeenCalled();
      expectNothingCharged();
    }
  );

  it("answers purchase_required with the paid amount as a 200", async () => {
    // Arrange
    vi.mocked(getApiPaymentProgress).mockResolvedValueOnce({
      paid: { amountMinor: 500, currencyCode: "RUB" },
      required: { amountMinor: 50_000, currencyCode: "RUB" },
      isMet: false,
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("x-gipiti-error-code")).toBe(
      "purchase_required"
    );
    expect(await answerText(response)).toContain(
      `Оплачено: ${formatCurrency(500, "RUB")}`
    );
    expect(acquireSlot).not.toHaveBeenCalled();
  });

  it("answers in the Responses shape and streams when the request streams", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue(refusedKey("expired"));

    // Act
    const response = await post(
      { model: "sonnet-5.5", input: SECRET_PROMPT, stream: true },
      RESPONSES_ROUTE
    );

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const body = await response.text();
    expect(body).toContain("event: response.completed");
    expect(body).toContain("Срок действия API-ключа истёк");
    expect(body).not.toContain(SECRET_PROMPT);
  });

  it("answers insufficient_balance with the needed and the available amount of the reservation, without a second balance read", async () => {
    // Arrange
    vi.mocked(getBalance).mockClear();
    reserveBudget.mockResolvedValue({
      kind: "insufficient_balance",
      availableMinor: -1240,
      requiredMinor: 5000,
      currencyCode: "RUB",
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("x-gipiti-error-code")).toBe(
      "insufficient_balance"
    );
    const text = await answerText(response);
    expect(text).toContain(
      `запросу нужно не меньше ${formatCurrency(5000, "RUB")}, доступно ${formatCurrency(-1240, "RUB")}`
    );
    expect(getBalance).not.toHaveBeenCalled();
    expectNoRequestContent(text);
    expect(forward).not.toHaveBeenCalled();
    expect(slotRelease).toHaveBeenCalledTimes(1);
    expectNothingCharged();
  });

  it("answers a budget too small for the minimum output as text and releases the hold and the slot", async () => {
    // Arrange
    reserveBudget.mockResolvedValue({
      kind: "reserved",
      reservation: buildReservation(0.000_001),
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("x-gipiti-error-code")).toBe(
      "insufficient_balance"
    );
    expect(forward).not.toHaveBeenCalled();
    expectHoldsReleasedOnce();
    expectNothingCharged();
  });

  it("answers key_spend_limit_reached with the key's limit", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue(
      authenticatedWithOption({ spendLimitMinor: 50_000 })
    );
    reserveBudget.mockResolvedValue({
      kind: "key_limit_reached",
      limitMinor: 50_000,
      spentMinor: 50_000,
      currencyCode: "RUB",
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("x-gipiti-error-code")).toBe(
      "key_spend_limit_reached"
    );
    const text = await answerText(response);
    expect(text).toContain(
      `Израсходовано ${formatCurrency(50_000, "RUB")} из месячного лимита ${formatCurrency(50_000, "RUB")}`
    );
    expect(text).not.toContain("нужно ещё");
    expect(text).toContain("1-го числа");
    expect(slotRelease).toHaveBeenCalledTimes(1);
  });

  it("logs the code, a warning and isAnsweredAsText for an answered refusal", async () => {
    // Arrange
    reserveBudget.mockResolvedValue({ kind: "no_balance" });

    // Act
    await post(chatBody());

    // Assert
    expect(console.info).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      "[public-api] request",
      expect.objectContaining({
        status: 200,
        errorCode: "insufficient_balance",
        errorSource: "api",
        isAnsweredAsText: true,
      })
    );
    expect(loggedText()).not.toContain(SECRET_PROMPT);
  });

  it("keeps the standard error when the body cannot be read", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue(refusedKey("revoked"));

    // Act
    const response = await post("{nope");

    // Assert
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("api_key_revoked");
  });

  it("keeps the status of a refusal that is not on the list", async () => {
    // Act
    const unknownModel = await post(chatBody({ model: "no-such-model" }));
    vi.mocked(checkPublicApiKeyRateLimit).mockResolvedValue({
      ...ALLOWED,
      success: false,
    });
    const limited = await post(chatBody());

    // Assert
    expect(unknownModel.status).toBe(404);
    expect(limited.status).toBe(429);
  });

  it("never answers an unknown key as text", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue({ kind: "unknown" });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("invalid_api_key");
  });
});

describe("the same refusals for a key with the option off", () => {
  beforeEach(() => {
    vi.mocked(getBalance).mockResolvedValue({
      currencyCode: "RUB",
      subscriptionAmount: 0,
      topupAmount: 0,
      total: 0,
    });
  });

  it.each([
    ["revoked", 401, "api_key_revoked"],
    ["expired", 401, "api_key_expired"],
    ["disabled", 403, "api_disabled"],
    ["email_not_verified", 403, "email_not_verified"],
  ] as const)("keeps %s as %i %s", async (kind, status, code) => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue({
      kind,
      shouldAnswerErrorsAsText: false,
      revokedReason: null,
    } as unknown as Awaited<ReturnType<typeof authenticateApiKey>>);

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
    expect(response.headers.get("x-gipiti-error-code")).toBeNull();
  });

  it("keeps a 402 for the balance and says what is available", async () => {
    // Arrange
    reserveBudget.mockResolvedValue({
      kind: "insufficient_balance",
      availableMinor: 0,
      requiredMinor: 100,
      currencyCode: "RUB",
    });

    // Act
    const response = await post(chatBody());

    // Assert
    expect(response.status).toBe(402);
    const { error } = await response.json();
    expect(error.code).toBe("insufficient_balance");
    expect(error.message).toContain(`доступно ${formatCurrency(0, "RUB")}`);
    expect(slotRelease).toHaveBeenCalledTimes(1);
  });
});
