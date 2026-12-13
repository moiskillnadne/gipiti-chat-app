import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import {
  catalogOf,
  PLAIN_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";
import { createGatewayHttpClient } from "@/server/integrations/ai-gateway/gateway-http";
import { createApiKey } from "@/server/modules/api-keys/create-api-key";
import { createApiBudgetReserver } from "@/server/modules/billing/api-budget";
import {
  createApiBudgetHoldStore,
  createMemoryHoldBackend,
} from "@/server/modules/billing/api-budget-holds";
// biome-ignore lint/performance/noNamespaceImport: vi.spyOn needs the module object
import * as balanceModule from "@/server/modules/billing/balance";
import { chargeUsage } from "@/server/modules/billing/balance";
import {
  acquireTurnSlot,
  type TurnSlot,
} from "@/server/modules/billing/turn-slots";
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
} from "@/server/modules/public-api/__tests__/gateway-fixtures";
import { settleApiRequest } from "@/server/modules/public-api/charge-api-usage";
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
  closeDatabaseConnection,
  readTransactions as readAllTransactions,
  readBalance,
  resetMoneyTables,
  seedActiveSubscription,
  seedCardPayment,
  seedCurrency,
  seedFxRate,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

import {
  type FakeGateway,
  sendJson,
  sendSse,
  startFakeGateway,
} from "./fake-gateway";

const COST_LEAK = /provider_metadata|gateway_cost|market_cost|"cost"/;
const noop = (): void => {
  // Replaced by the test once it has a gate to open.
};
/** Reads a response to its end; a stream that breaks is expected here. */
const drainQuietly = async (response: Response): Promise<void> => {
  try {
    await response.text();
  } catch {
    // The upstream broke on purpose.
  }
};
const RUB_PER_USD = 100;
const MARKUP = 1.5;
const GATEWAY_TOKEN = "test-gateway-token";
const FAST_LOOKUP = { firstDelayMs: 5, intervalMs: 5, giveUpAfterMs: 400 };

let fake: FakeGateway;
const afterTasks: (() => Promise<void>)[] = [];
const holdStore = createApiBudgetHoldStore({
  backend: createMemoryHoldBackend(),
});
const reserver = createApiBudgetReserver({ holdStore: () => holdStore });

/** The minor units a USD cost is charged at, as `usdToMinorUnits` rounds. */
const expectedMinor = (usd: number): number =>
  Math.ceil(Number((usd * RUB_PER_USD * MARKUP * 100).toFixed(6)));

/**
 * The account's rows without the card top-up that `seedAccount` writes to
 * pass the payment threshold: these tests look at what the API calls wrote.
 */
const readTransactions = async (userId: string) =>
  (await readAllTransactions(userId)).filter(
    (row) => row.type !== "topup_purchase"
  );

type Account = { userId: string; apiKeyId: string; secret: string };

const seedAccount = async ({
  topupAmount = 1_000_000,
  spendLimitMinor = null,
  hasSubscription = true,
  hasPaid = true,
  subscriptionPeriodEnd,
  shouldAnswerErrorsAsText = false,
}: {
  topupAmount?: number;
  spendLimitMinor?: number | null;
  /** A subscription matters only for the API debt; keys need a payment. */
  hasSubscription?: boolean;
  /** Paid the threshold by card (a 500 RUB top-up). */
  hasPaid?: boolean;
  subscriptionPeriodEnd?: Date;
  /** The key's "errors as answer" option. */
  shouldAnswerErrorsAsText?: boolean;
} = {}): Promise<Account> => {
  const userId = await seedUserWithBalance({ topupAmount });
  if (hasPaid) {
    await seedCardPayment(userId);
  }
  if (hasSubscription) {
    await seedActiveSubscription(userId, subscriptionPeriodEnd);
  }
  await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
  const created = await createApiKey({
    expectedTokenVersion: 0,
    userId,
    name: "integration",
    spendLimitMinor,
    expiresAt: null,
    shouldAnswerErrorsAsText,
  });
  if (created.kind !== "created") {
    throw new Error(`expected created, got ${created.kind}`);
  }

  return { userId, apiKeyId: created.apiKey.id, secret: created.secret };
};

const buildDeps = (
  overrides: Partial<GenerationDeps> = {}
): GenerationDeps => ({
  isEnabledForUser: () => Promise.resolve(true),
  clientIp: null,
  runAfterResponse: (task) => {
    afterTasks.push(task);
  },
  getCatalog: () => Promise.resolve(catalogOf(PLAIN_ENTRY)),
  gateway: createGatewayHttpClient({
    baseUrl: fake.baseUrl,
    resolveCredential: () =>
      Promise.resolve({ token: GATEWAY_TOKEN, authMethod: "api-key" }),
  }),
  reserveBudget: reserver.reserve,
  settleOptions: { schedule: FAST_LOOKUP },
  ...overrides,
});

const callApi = (
  account: Account,
  body: unknown,
  route = CHAT_COMPLETIONS_ROUTE,
  deps: GenerationDeps = buildDeps()
): Promise<Response> =>
  handleGenerationRequest(
    new Request("https://api.test/v1", {
      method: "POST",
      headers: {
        authorization: `Bearer ${account.secret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    deps,
    route
  );

const settleAfterResponse = async (): Promise<void> => {
  while (afterTasks.length > 0) {
    await afterTasks.shift()?.();
  }
};

const chatBody = (extra: object = {}) => ({
  model: "sonnet-5.5",
  messages: [{ role: "user", content: "привет" }],
  ...extra,
});

const answerWith =
  (body: unknown) =>
  (_request: unknown, serverResponse: Parameters<typeof sendJson>[0]) =>
    sendJson(serverResponse, 200, body);

const splitEvents = (text: string): string[] =>
  text.split("\n\n").filter((event) => event !== "");

/** A hold taken with a huge want gets everything the balance still allows. */
const reserveEverything = async (account: Account) => {
  const result = await reserver.reserve({
    userId: account.userId,
    apiKeyId: account.apiKeyId,
    keySpendLimitMinor: null,
    wantedUsd: 1_000_000,
    minimumUsd: 0.000_001,
    ttlMs: 60_000,
  });
  if (result.kind !== "reserved") {
    throw new Error(`expected reserved, got ${result.kind}`);
  }
  await result.reservation.release();

  return result.reservation.heldMinor;
};

const countFreeApiSlots = async (userId: string): Promise<number> => {
  const taken: TurnSlot[] = [];
  for (;;) {
    const slot = await acquireTurnSlot({ userId, kind: "api", ttlMs: 60_000 });
    if (!slot) {
      break;
    }
    taken.push(slot);
  }
  await Promise.all(taken.map((slot) => slot.release()));

  return taken.length;
};

beforeAll(async () => {
  fake = await startFakeGateway();
});

beforeEach(async () => {
  await resetMoneyTables();
  await seedCurrency();
  await seedFxRate(RUB_PER_USD);
  fake.reset();
  afterTasks.length = 0;
  vi.spyOn(console, "info").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await fake.close();
  await closeDatabaseConnection();
});

describe("a non-streamed chat completion", () => {
  it("charges the gateway's cost at the API markup and tells the client nothing of it", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(CHAT_ANSWER));

    // Act
    const response = await callApi(account, chatBody());
    const text = await response.text();
    await settleAfterResponse();

    // Assert: the row.
    const [debit] = await readTransactions(account.userId);
    expect(debit).toMatchObject({
      type: "usage_debit",
      apiKeyId: account.apiKeyId,
      modelId: "sonnet-5.5",
      amount: -expectedMinor(COST_USD),
      referenceType: "gateway_generation",
      referenceId: GENERATION_ID,
    });
    expect(Number(debit.markup)).toBe(MARKUP);
    expect(Number(debit.usdCost)).toBe(COST_USD);
    expect((await readBalance(account.userId)).topupAmount).toBe(
      100_000 - expectedMinor(COST_USD)
    );

    // Assert: the client's answer.
    expect(response.status).toBe(200);
    expect(text).not.toMatch(COST_LEAK);
    expect(JSON.parse(text).choices[0].message.content).toBe("Привет, друг");

    // Assert: the gateway saw our credential and the lowered cap, not the user's key.
    const [upstream] = fake.requests;
    expect(upstream.url).toBe("/v1/chat/completions");
    expect(upstream.headers.authorization).toBe(`Bearer ${GATEWAY_TOKEN}`);
    expect(upstream.headers["ai-reporting-user"]).toBeUndefined();
    expect(JSON.stringify(upstream.headers)).not.toContain(account.secret);
    expect(JSON.parse(upstream.body)).toMatchObject({
      model: "anthropic/claude-sonnet-5.5",
      max_tokens: 16_384,
    });
  });

  it("forwards the cache marker and charges the cost the gateway reported for a cached prompt", async () => {
    // Arrange: modelled on the spike's second request, which read the prompt
    // from the cache (docs/plans/api-keys/spike-findings.md, caching addendum).
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(
      answerWith({
        ...CHAT_ANSWER,
        usage: {
          ...CHAT_ANSWER.usage,
          prompt_tokens: 4800,
          prompt_tokens_details: { cached_tokens: 4608 },
          cache_creation_input_tokens: 0,
        },
      })
    );

    // Act
    const response = await callApi(account, chatBody());
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(COST_USD);
    expect(debit.amount).toBe(-expectedMinor(COST_USD));
    expect(JSON.parse(fake.requests[0].body).providerOptions).toEqual({
      gateway: { caching: "auto" },
    });
    // The client still sees the cached count, and no cost.
    expect(JSON.parse(text).usage.prompt_tokens_details.cached_tokens).toBe(
      4608
    );
    expect(text).not.toMatch(COST_LEAK);
  });

  it("releases the hold and the slot, so the next request can reserve the full balance", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(CHAT_ANSWER));

    // Act
    await callApi(account, chatBody());
    await settleAfterResponse();

    // Assert
    const { topupAmount } = await readBalance(account.userId);
    expect(await reserveEverything(account)).toBe(topupAmount);
    expect(await countFreeApiSlots(account.userId)).toBe(8);
  });
});

describe("a streamed chat completion", () => {
  it("relays the stream, sanitising only the cost chunk, and charges the same", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    const upstreamBytes = toSseBytes(CHAT_STREAM_EVENTS);
    fake.respond((_request, serverResponse) =>
      sendSse(serverResponse, [upstreamBytes], { generationId: GENERATION_ID })
    );

    // Act
    const response = await callApi(account, chatBody({ stream: true }));
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    const upstreamEvents = splitEvents(new TextDecoder().decode(upstreamBytes));
    const clientEvents = splitEvents(text);
    expect(clientEvents).toHaveLength(upstreamEvents.length);
    upstreamEvents.forEach((event, index) => {
      if (event.includes("provider_metadata")) {
        expect(clientEvents[index]).not.toMatch(COST_LEAK);
      } else {
        expect(clientEvents[index]).toBe(event);
      }
    });
    const [debit] = await readTransactions(account.userId);
    expect(debit).toMatchObject({
      apiKeyId: account.apiKeyId,
      amount: -expectedMinor(COST_USD),
      referenceId: GENERATION_ID,
    });
    expect(await countFreeApiSlots(account.userId)).toBe(8);
  });

  it("keeps reading the upstream to its end and charges when the client cancels after one chunk", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    const chunks = CHAT_STREAM_EVENTS.map((event) => toSseBytes([event]));
    fake.respond((_request, serverResponse) =>
      sendSse(serverResponse, chunks, {
        generationId: GENERATION_ID,
        delayMs: 20,
      })
    );

    // Act
    const response = await callApi(account, chatBody({ stream: true }));
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    await settleAfterResponse();

    // Assert
    const [debit] = await readTransactions(account.userId);
    expect(debit.amount).toBe(-expectedMinor(COST_USD));
    expect(Number(debit.usdCost)).toBe(COST_USD);
    expect(await reserveEverything(account)).toBe(
      (await readBalance(account.userId)).topupAmount
    );
  });

  it("charges what the lookup says when the upstream breaks before the cost chunk", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    const chunks = CHAT_STREAM_EVENTS.map((event) => toSseBytes([event]));
    fake.respond((_request, serverResponse) =>
      sendSse(serverResponse, chunks, {
        generationId: GENERATION_ID,
        breakAfterChunks: 2,
      })
    );
    fake.setLookup(0.0042, 2);

    // Act
    const response = await callApi(account, chatBody({ stream: true }));
    await drainQuietly(response);
    await settleAfterResponse();

    // Assert
    expect(fake.lookups).toEqual([GENERATION_ID, GENERATION_ID, GENERATION_ID]);
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(0.0042);
    expect(debit.amount).toBe(-expectedMinor(0.0042));
    expect(console.error).not.toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.anything()
    );
  });

  it("charges the reserved budget and logs it when the lookup never answers", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    const chunks = CHAT_STREAM_EVENTS.map((event) => toSseBytes([event]));
    fake.respond((_request, serverResponse) =>
      sendSse(serverResponse, chunks, {
        generationId: GENERATION_ID,
        breakAfterChunks: 2,
      })
    );
    const reserveSpy = vi.fn(reserver.reserve);

    // Act
    const response = await callApi(
      account,
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ reserveBudget: reserveSpy })
    );
    await drainQuietly(response);
    await settleAfterResponse();

    // Assert
    const result = await reserveSpy.mock.results[0].value;
    const budgetUsd = result.reservation.budgetUsd as number;
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBeCloseTo(budgetUsd, 12);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.objectContaining({
        apiKeyId: account.apiKeyId,
        userId: account.userId,
        generationId: GENERATION_ID,
      })
    );
  });
});

describe("the Responses endpoint", () => {
  it("charges the cost of a non-streamed Responses answer", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(RESPONSES_ANSWER));

    // Act
    const response = await callApi(
      account,
      { model: "sonnet-5.5", input: "hi" },
      RESPONSES_ROUTE
    );
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(fake.requests[0].url).toBe("/v1/responses");
    expect(JSON.parse(fake.requests[0].body).max_output_tokens).toBe(16_384);
    expect(text).not.toContain("provider_metadata");
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(COST_USD);
    expect(debit.referenceId).toBe(GENERATION_ID);
  });

  it("charges the cost in response.completed of a streamed Responses answer", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond((_request, serverResponse) =>
      sendSse(serverResponse, [toSseBytes(RESPONSES_STREAM_EVENTS)], {
        generationId: GENERATION_ID,
      })
    );

    // Act
    const response = await callApi(
      account,
      { model: "sonnet-5.5", input: "hi", stream: true },
      RESPONSES_ROUTE
    );
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(text).toContain("event: response.completed");
    expect(text).not.toContain("provider_metadata");
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(COST_USD);
  });
});

describe("hosted web search on Responses", () => {
  it("charges the reported cost once and releases the holds", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(WEB_SEARCH_RESPONSES_ANSWER));
    const lunaCatalog = catalogOf({
      id: "openai/gpt-6-luna",
      type: "language",
      pricing: { input: "0.000002", output: "0.00001", web_search: "10" },
    });

    // Act
    const response = await callApi(
      account,
      {
        model: "gpt-6-luna",
        input: "weather?",
        tools: [{ type: "web_search" }],
      },
      RESPONSES_ROUTE,
      buildDeps({ getCatalog: () => Promise.resolve(lunaCatalog) })
    );
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(200);
    expect(text).not.toContain("billableWebSearchCalls");
    expect(JSON.parse(fake.requests[0].body).max_tool_calls).toBe(3);
    const debits = await readTransactions(account.userId);
    expect(debits).toHaveLength(1);
    expect(debits[0].amount).toBe(-expectedMinor(WEB_SEARCH_COST_USD));
    expect(debits[0].referenceId).toBe(GENERATION_ID);
    expect(await reserveEverything(account)).toBe(
      100_000 - expectedMinor(WEB_SEARCH_COST_USD)
    );
    expect(await countFreeApiSlots(account.userId)).toBe(8);
  });
});

describe("the Cursor path", () => {
  it("forwards to /cursor/v1/chat/completions", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(CHAT_ANSWER));

    // Act
    const response = await callApi(
      account,
      chatBody({ tools: [{ type: "function", name: "f", parameters: {} }] }),
      CURSOR_CHAT_COMPLETIONS_ROUTE
    );
    await response.text();
    await settleAfterResponse();

    // Assert
    expect(fake.requests[0].url).toBe("/cursor/v1/chat/completions");
    expect(await readTransactions(account.userId)).toHaveLength(1);
  });
});

describe("refusals that forward nothing", () => {
  it("answers 402 for an empty balance", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 0 });

    // Act
    const response = await callApi(account, chatBody());

    // Assert
    expect(response.status).toBe(402);
    expect((await response.json()).error.code).toBe("insufficient_balance");
    expect(fake.requests).toHaveLength(0);
    expect(await countFreeApiSlots(account.userId)).toBe(8);
  });

  it("answers 403 purchase_required for a key whose owner has not paid the threshold, even with a subscription, charging and holding nothing", async () => {
    // Arrange
    const account = await seedAccount({ hasPaid: false });

    // Act
    const response = await callApi(account, chatBody());

    // Assert
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("purchase_required");
    expect(fake.requests).toHaveLength(0);
    expect(await readTransactions(account.userId)).toHaveLength(0);
    expect(await countFreeApiSlots(account.userId)).toBe(8);
    expect(await reserveEverything(account)).toBe(
      (await readBalance(account.userId)).topupAmount
    );
  });

  it("answers a flagged key on an empty balance with a 200 text, writing no transaction and releasing the slot", async () => {
    // Arrange
    const account = await seedAccount({
      topupAmount: 0,
      shouldAnswerErrorsAsText: true,
    });

    // Act
    const response = await callApi(account, chatBody());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("x-gipiti-error-code")).toBe(
      "insufficient_balance"
    );
    const text = (await response.json()).choices[0].message.content;
    expect(text).toContain("Недостаточно средств на балансе GIPITI");
    expect(text).toContain("Insufficient GIPITI balance");
    expect(fake.requests).toHaveLength(0);
    expect(await readTransactions(account.userId)).toHaveLength(0);
    expect(await countFreeApiSlots(account.userId)).toBe(8);
  });

  it("streams the text of a flagged key whose owner has not paid, writing no transaction", async () => {
    // Arrange
    const account = await seedAccount({
      hasPaid: false,
      shouldAnswerErrorsAsText: true,
    });

    // Act
    const response = await callApi(account, chatBody({ stream: true }));

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const events = splitEvents(await response.text());
    expect(events.at(-1)).toBe("data: [DONE]");
    expect(events[0]).toContain("Оплачено");
    expect(fake.requests).toHaveLength(0);
    expect(await readTransactions(account.userId)).toHaveLength(0);
  });

  it("answers 402 for a key whose monthly limit is spent", async () => {
    // Arrange
    const account = await seedAccount({
      topupAmount: 1_000_000,
      spendLimitMinor: 100,
    });
    await chargeUsage({
      userId: account.userId,
      usdCost: 1,
      apiKeyId: account.apiKeyId,
      markup: MARKUP,
    });

    // Act
    const response = await callApi(account, chatBody());

    // Assert
    expect(response.status).toBe(402);
    expect((await response.json()).error.code).toBe("key_spend_limit_reached");
    expect(fake.requests).toHaveLength(0);
  });

  it("answers 400 or 404 for a model that is not offered", async () => {
    // Arrange
    const account = await seedAccount();

    // Act
    const unsupported = await callApi(account, chatBody({ model: "grok-4.7" }));
    const unknown = await callApi(account, chatBody({ model: "nope" }));

    // Assert
    expect(unsupported.status).toBe(400);
    expect(unknown.status).toBe(404);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("the gateway's failures", () => {
  it("answers 502 for an upstream 500, charges nothing and releases", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond((_request, serverResponse) =>
      sendJson(serverResponse, 500, { error: { message: "gateway down" } })
    );

    // Act
    const response = await callApi(account, chatBody());

    // Assert
    expect(response.status).toBe(502);
    expect(await readTransactions(account.userId)).toHaveLength(0);
    expect(await reserveEverything(account)).toBe(100_000);
    expect(await countFreeApiSlots(account.userId)).toBe(8);
  });

  it("passes an upstream 400 through without a charge", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    const error = {
      error: {
        message: "bad tools",
        type: "invalid_request_error",
        param: "tools.0",
      },
    };
    fake.respond((_request, serverResponse) =>
      sendJson(serverResponse, 400, error)
    );

    // Act
    const response = await callApi(account, chatBody());

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(error);
    expect(await readTransactions(account.userId)).toHaveLength(0);
    expect(await reserveEverything(account)).toBe(100_000);
  });
});

describe("a BYOK generation: the gateway reports zero, the provider bills the owner", () => {
  const MARKET_USD = 0.000_718;

  /** The sanitised fixture with the cost fields of a BYOK answer. */
  const byokAnswer = (withCost: boolean) => {
    const answer = JSON.parse(JSON.stringify(CHAT_ANSWER));
    const gateway = answer.choices[0].message.provider_metadata.gateway;
    if (withCost) {
      Object.assign(gateway, {
        cost: "0",
        gatewayCost: "0",
        marketCost: String(MARKET_USD),
        surchargeCost: "0",
      });
      Object.assign(answer.usage, {
        cost: 0,
        gateway_cost: 0,
        market_cost: MARKET_USD,
        is_byok: true,
      });
    } else {
      answer.choices[0].message.provider_metadata = undefined;
      answer.usage = { prompt_tokens: 9, completion_tokens: 4 };
    }

    return answer;
  };

  it("charges the market cost at the API markup, with the generation as reference", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(byokAnswer(true)));

    // Act
    const response = await callApi(account, chatBody());
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(text).not.toMatch(COST_LEAK);
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(MARKET_USD);
    expect(debit.amount).toBe(-expectedMinor(MARKET_USD));
    expect(debit.referenceId).toBe(GENERATION_ID);
    expect(console.warn).not.toHaveBeenCalledWith(
      "[public-api] zero cost for a priced model",
      expect.anything()
    );
  });

  it("charges the same through the lookup when the answer carries no cost", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(byokAnswer(false)));
    fake.setLookup(MARKET_USD, 0, { isByok: true });

    // Act
    const response = await callApi(account, chatBody());
    await response.text();
    await settleAfterResponse();

    // Assert
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(MARKET_USD);
    expect(debit.amount).toBe(-expectedMinor(MARKET_USD));
    expect(debit.referenceId).toBe(GENERATION_ID);
  });
});

describe("a charge above the balance: API debt", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const DEBT_LIMIT_MINOR = 100_000;

  /** A plain answer whose every cost field says `costUsd`. */
  const answerCosting = (costUsd: number) => {
    const answer = JSON.parse(JSON.stringify(CHAT_ANSWER));
    Object.assign(answer.choices[0].message.provider_metadata.gateway, {
      cost: String(costUsd),
      marketCost: String(costUsd),
      gatewayCost: String(costUsd),
      inferenceCost: String(costUsd),
    });
    Object.assign(answer.usage, {
      cost: costUsd,
      market_cost: costUsd,
      gateway_cost: costUsd,
    });

    return answer;
  };

  const sendCostly = async (account: Account, costUsd: number) => {
    fake.respond(answerWith(answerCosting(costUsd)));
    const response = await callApi(account, chatBody());
    await response.text();
    await settleAfterResponse();
  };

  it("leaves the balance negative, then refuses the next request with nothing forwarded", async () => {
    // Arrange: 2 USD costs 30 000 minor at the API markup, the balance 20 000.
    const account = await seedAccount({ topupAmount: 20_000 });

    // Act
    await sendCostly(account, 2);
    const next = await callApi(account, chatBody());

    // Assert
    const [debit] = await readTransactions(account.userId);
    expect(debit.amount).toBe(-30_000);
    expect(debit.metadata).toMatchObject({ debtAmount: 10_000 });
    expect((await readBalance(account.userId)).topupAmount).toBe(-10_000);
    expect(next.status).toBe(402);
    expect((await next.json()).error.code).toBe("insufficient_balance");
    expect(fake.requests).toHaveLength(1);
  });

  it("stops at the debt limit and floors the rest", async () => {
    // Arrange: 100 USD costs 1 500 000 minor.
    const account = await seedAccount({ topupAmount: 20_000 });

    // Act
    await sendCostly(account, 100);

    // Assert
    expect((await readBalance(account.userId)).topupAmount).toBe(
      -DEBT_LIMIT_MINOR
    );
    const [debit] = await readTransactions(account.userId);
    expect(debit.amount).toBe(-(20_000 + DEBT_LIMIT_MINOR));
    expect(debit.metadata).toMatchObject({
      debtAmount: DEBT_LIMIT_MINOR,
      shortfallAmount: 1_500_000 - 20_000 - DEBT_LIMIT_MINOR,
    });
  });

  it("floors at zero for a subscription more than 3 days past its period end", async () => {
    // Arrange
    const account = await seedAccount({
      topupAmount: 20_000,
      subscriptionPeriodEnd: new Date(Date.now() - 4 * DAY_MS),
    });

    // Act
    await sendCostly(account, 2);

    // Assert
    expect((await readBalance(account.userId)).topupAmount).toBe(0);
    const [debit] = await readTransactions(account.userId);
    expect(debit.amount).toBe(-20_000);
    expect(debit.metadata).toMatchObject({ shortfallAmount: 10_000 });
  });

  it("still takes debt 2 days past the period end", async () => {
    // Arrange
    const account = await seedAccount({
      topupAmount: 20_000,
      subscriptionPeriodEnd: new Date(Date.now() - 2 * DAY_MS),
    });

    // Act
    await sendCostly(account, 2);

    // Assert
    expect((await readBalance(account.userId)).topupAmount).toBe(-10_000);
  });
});

describe("generations that outlive a timeout", () => {
  /** Never ends: one event is sent, then the connection stays silent. */
  const stallAfterFirstEvent = (
    _request: unknown,
    serverResponse: Parameters<typeof sendJson>[0]
  ): void => {
    serverResponse.writeHead(200, {
      "content-type": "text/event-stream",
      "x-generation-id": GENERATION_ID,
    });
    serverResponse.write(toSseBytes([CHAT_STREAM_EVENTS[0]]));
  };

  it("charges the lookup's cost for a stream that stalls past the deadline, and closes the client's stream", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(stallAfterFirstEvent);
    fake.setLookup(0.0031, 1);

    // Act
    const response = await callApi(
      account,
      chatBody({ stream: true }),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ streamLimits: { deadlineMs: 80 } })
    );
    const text = await response.text();
    await settleAfterResponse();

    // Assert
    expect(text).toContain("data:");
    expect(text).not.toContain("[DONE]");
    expect(fake.lookups).toContain(GENERATION_ID);
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(0.0031);
    expect(debit.referenceId).toBe(GENERATION_ID);
    expect(await reserveEverything(account)).toBe(
      (await readBalance(account.userId)).topupAmount
    );
  });

  it("charges the lookup's cost when a non-streamed body stalls after its headers", async () => {
    // Arrange: headers and the start of a body, then silence.
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond((_request, serverResponse) => {
      serverResponse.writeHead(200, {
        "content-type": "application/json",
        "x-generation-id": GENERATION_ID,
      });
      serverResponse.write('{"id":"');
    });
    fake.setLookup(0.0027, 1);

    // Act
    const response = await callApi(
      account,
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ streamLimits: { deadlineMs: 80 } })
    );
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBe(0.0027);
    expect(debit.referenceId).toBe(GENERATION_ID);
    expect(await reserveEverything(account)).toBe(
      (await readBalance(account.userId)).topupAmount
    );
  });

  it("charges the reserved budget when a non-streamed answer's headers time out", async () => {
    // Arrange: the gateway takes longer than the client's headers timeout.
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(async (_request, serverResponse) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      sendJson(serverResponse, 200, CHAT_ANSWER);
    });
    const reserveSpy = vi.fn(reserver.reserve);

    // Act
    const response = await callApi(
      account,
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({
        reserveBudget: reserveSpy,
        gateway: createGatewayHttpClient({
          baseUrl: fake.baseUrl,
          headersTimeoutMs: 60,
          resolveCredential: () =>
            Promise.resolve({ token: GATEWAY_TOKEN, authMethod: "api-key" }),
        }),
      })
    );
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    const result = await reserveSpy.mock.results[0].value;
    const [debit] = await readTransactions(account.userId);
    expect(Number(debit.usdCost)).toBeCloseTo(
      result.reservation.budgetUsd as number,
      12
    );
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] charged the estimate",
      expect.objectContaining({ reason: "timeout" })
    );
    expect(await reserveEverything(account)).toBe(
      (await readBalance(account.userId)).topupAmount
    );
  });

  it("charges nothing when nothing listens at the gateway's address", async () => {
    // Arrange: a port that was open a moment ago and is closed now.
    const account = await seedAccount({ topupAmount: 100_000 });
    const closed = await startFakeGateway();
    const closedUrl = closed.baseUrl;
    await closed.close();

    // Act
    const response = await callApi(
      account,
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({
        gateway: createGatewayHttpClient({
          baseUrl: closedUrl,
          resolveCredential: () =>
            Promise.resolve({ token: GATEWAY_TOKEN, authMethod: "api-key" }),
        }),
      })
    );
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    expect(await readTransactions(account.userId)).toHaveLength(0);
    expect((await readBalance(account.userId)).topupAmount).toBe(100_000);
    // Real undici: the refused connection is classified as "not sent".
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] gateway unreachable",
      expect.objectContaining({ apiKeyId: account.apiKeyId })
    );
    expect(console.error).not.toHaveBeenCalledWith(
      "[public-api] upstream failed after send, not charged",
      expect.anything()
    );
  });

  it("charges nothing, and says so loudly, when the connection drops after the send", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond((_request, serverResponse) => {
      serverResponse.destroy();
    });

    // Act
    const response = await callApi(account, chatBody());
    await settleAfterResponse();

    // Assert
    expect(response.status).toBe(502);
    expect(await readTransactions(account.userId)).toHaveLength(0);
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] upstream failed after send, not charged",
      expect.objectContaining({ apiKeyId: account.apiKeyId })
    );
  });
});

describe("what is stripped before the gateway sees the request", () => {
  it("drops providerOptions and service_tier, forces store false, refuses hosted tools", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    fake.respond(answerWith(RESPONSES_ANSWER));

    // Act
    const sent = await callApi(
      account,
      {
        model: "sonnet-5.5",
        input: "привет",
        store: true,
        service_tier: "priority",
        providerOptions: { anthropic: { thinking: { budgetTokens: 99_999 } } },
        max_output_tokens: 1_000_000,
      },
      RESPONSES_ROUTE
    );
    await settleAfterResponse();
    const refused = await callApi(
      account,
      chatBody({ tools: [{ type: "web_search" }] })
    );

    // Assert
    expect(sent.status).toBe(200);
    const upstream = JSON.parse(fake.requests[0].body);
    expect(upstream.providerOptions).toEqual({ gateway: { caching: "auto" } });
    expect(upstream).not.toHaveProperty("service_tier");
    expect(upstream.store).toBe(false);
    expect(upstream.max_output_tokens).toBeLessThan(1_000_000);
    expect(refused.status).toBe(400);
    expect(fake.requests).toHaveLength(1);
  });
});

describe("two requests at once on a balance that pays for one worst case", () => {
  it("lowers the cap of the second and never holds more than the balance", async () => {
    // Arrange: one default worst case is about 2 500 kopecks.
    const balanceMinor = 3000;
    const account = await seedAccount({ topupAmount: balanceMinor });
    const reservations: number[] = [];
    const reserveSpy = vi.fn(
      async (input: Parameters<typeof reserver.reserve>[0]) => {
        const result = await reserver.reserve(input);
        if (result.kind === "reserved") {
          reservations.push(result.reservation.heldMinor);
        }

        return result;
      }
    );
    let openGate: () => void = noop;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let answerCount = 0;
    fake.respond(async (_request, serverResponse) => {
      await gate;
      // One charge per generation: each answer is its own generation.
      answerCount += 1;
      sendJson(
        serverResponse,
        200,
        JSON.parse(
          JSON.stringify(CHAT_ANSWER).replaceAll(
            GENERATION_ID,
            `${GENERATION_ID}_${answerCount}`
          )
        )
      );
    });

    // Act: both are in flight at the gateway before either answers.
    const first = callApi(
      account,
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ reserveBudget: reserveSpy })
    );
    await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
    const second = callApi(
      account,
      chatBody(),
      CHAT_COMPLETIONS_ROUTE,
      buildDeps({ reserveBudget: reserveSpy })
    );
    await vi.waitFor(() => expect(fake.requests).toHaveLength(2));
    openGate();
    await Promise.all([first, second]);
    await settleAfterResponse();

    // Assert
    const caps = fake.requests.map(
      (request) => JSON.parse(request.body).max_tokens as number
    );
    expect(caps[0]).toBe(16_384);
    expect(caps[1]).toBeLessThan(caps[0]);
    expect(caps[1]).toBeGreaterThanOrEqual(256);
    expect(
      reservations.reduce((sum, held) => sum + held, 0)
    ).toBeLessThanOrEqual(balanceMinor);
    const debits = await readTransactions(account.userId);
    expect(debits).toHaveLength(2);
  });
});

describe("settling one generation more than once", () => {
  const settle = (account: Account, generationId: string) =>
    settleApiRequest({
      userId: account.userId,
      apiKeyId: account.apiKeyId,
      modelId: "sonnet-5.5",
      costUsd: COST_USD,
      generationId,
      fallbackUsd: 1,
      gateway: { lookupGeneration: () => Promise.resolve(null) },
      holds: { release: () => Promise.resolve() },
      sleep: () => Promise.resolve(),
    });

  it("writes no second row and does not throw when the generation is charged again", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    await settle(account, "gen_twice");

    // Act
    const second = await settle(account, "gen_twice");

    // Assert
    const rows = await readTransactions(account.userId);
    expect(rows).toHaveLength(1);
    expect((await readBalance(account.userId)).topupAmount).toBe(
      100_000 - expectedMinor(COST_USD)
    );
    expect(second).toMatchObject({
      usdCharged: COST_USD,
      chargedMinor: null,
      isEstimateCharged: false,
    });
  });

  it("charges two different generations of the same user", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });

    // Act
    await settle(account, "gen_one");
    await settle(account, "gen_two");

    // Assert
    expect(await readTransactions(account.userId)).toHaveLength(2);
  });

  it("writes exactly one row when the first attempt fails and the retry succeeds", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });
    const real = balanceModule.chargeUsage;
    const chargeSpy = vi
      .spyOn(balanceModule, "chargeUsage")
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockImplementation(real);

    // Act
    const result = await settle(account, "gen_retry");

    // Assert
    expect(chargeSpy).toHaveBeenCalledTimes(2);
    expect(await readTransactions(account.userId)).toHaveLength(1);
    expect(result.chargedMinor).toBe(expectedMinor(COST_USD));
  });

  it("charges a generation id longer than the column without a reference", async () => {
    // Arrange
    const account = await seedAccount({ topupAmount: 100_000 });

    // Act
    await settle(account, `gen_${"x".repeat(200)}`);

    // Assert
    const [debit] = await readTransactions(account.userId);
    expect(debit.referenceId).toBeNull();
    expect(debit.amount).toBe(-expectedMinor(COST_USD));
  });
});
