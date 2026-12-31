/**
 * What the mobile app does in one sitting, against the real database: sign in,
 * send a message, lose the connection, resume, read, retry, rename, report.
 * Only the model is a stand-in. There is no Redis here, so a lost connection
 * stops the turn (with resumable streams it would keep running).
 */
import { randomUUID } from "node:crypto";

import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { GET as getStreamRoute } from "@/app/api/v1/chats/[chatId]/stream/route";
import { POST as postTurnRoute } from "@/app/api/v1/chats/[chatId]/turns/route";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { myProvider } from "@/lib/ai/providers";
import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { db } from "@/server/db/connection";
import { messageReport, transaction, user } from "@/server/db/schema";
import { generateHashedPassword } from "@/server/db/utils";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedFxRate,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

// `after()` needs a request scope, which a direct route call does not have.
vi.mock("next/server", async () => {
  const actual =
    await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: vi.fn() };
});

const ORIGIN = "http://localhost";
const PASSWORD = "Str0ng!Passw0rd";
const BALANCE_MINOR = 100_000;
/** The first resume waits for the stopped turn to be charged and stored. */
const STOPPED_TURN_TIMEOUT_MS = 10_000;
// A stopped answer has no cost from the gateway: it is priced from the catalog
// of models.dev, so the stand-in has an entry there.
const PRICED_MODEL_ID = "openai/priced-model";
const PRICE_CATALOG = {
  openai: {
    id: "openai",
    name: "OpenAI",
    models: {
      "priced-model": {
        id: "priced-model",
        name: "Priced model",
        cost: { input: 3, output: 15 },
      },
    },
  },
};
const handlers = createHandler(v1Router, { prefix: "/api/v1" });

const FINISH = {
  type: "finish" as const,
  finishReason: { unified: "stop" as const, raw: "stop" },
  providerMetadata: { gateway: { cost: "0.01" } },
  usage: {
    inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 500, text: 500, reasoning: 0 },
  },
};

/** Writes the start of an answer and then nothing, until the turn is stopped. */
const hangingAnswer = (
  signal: AbortSignal | undefined
): ReadableStream<never> =>
  new ReadableStream({
    start(controller) {
      const write = (chunk: object) => controller.enqueue(chunk as never);
      write({ type: "text-start", id: "text-1" });
      write({ type: "text-delta", id: "text-1", delta: "The first half" });
      signal?.addEventListener("abort", () => controller.error(signal.reason));
    },
  });

const wholeAnswer = () =>
  simulateReadableStream({
    chunks: [
      { type: "text-start" as const, id: "text-2" },
      { type: "text-delta" as const, id: "text-2", delta: "The whole answer" },
      { type: "text-end" as const, id: "text-2" },
      FINISH,
    ],
  });

let callCount = 0;
/** The first call is the one the connection is lost in. */
const model = new MockLanguageModelV4({
  modelId: PRICED_MODEL_ID,
  doStream: ({ abortSignal }) => {
    callCount += 1;
    return Promise.resolve({
      stream: callCount === 1 ? hangingAnswer(abortSignal) : wholeAnswer(),
    });
  },
});

type Answer = { status: number; body: unknown };

const api = async (
  method: "GET" | "POST" | "PATCH",
  path: string,
  { token, body }: { token?: string; body?: unknown } = {}
): Promise<Answer> => {
  const response = await handlers[method](
    new Request(`${ORIGIN}/api/v1${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  );
  const text = await response.text();

  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const signIn = async (): Promise<{ userId: string; token: string }> => {
  const userId = await seedUserWithBalance({ topupAmount: BALANCE_MINOR });
  const [{ email }] = await db
    .update(user)
    .set({
      password: generateHashedPassword(PASSWORD),
      emailVerified: true,
    })
    .where(eq(user.id, userId))
    .returning({ email: user.email });
  const login = await api("POST", "/auth/login", {
    body: { email, password: PASSWORD, client: { platform: "ios" } },
  });
  const { tokens } = login.body as { tokens: { accessToken: string } };

  return { userId, token: tokens.accessToken };
};

const sendTurn = (
  token: string,
  chatId: string,
  body: object,
  signal?: AbortSignal
): Promise<Response> =>
  postTurnRoute(
    new Request(`${ORIGIN}/api/v1/chats/${chatId}/turns`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal,
    }),
    { params: Promise.resolve({ chatId }) }
  );

/** Reads the stream until `needle` shows up, or to its end without one. */
const readStream = async (
  response: Response,
  needle?: string
): Promise<string> => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (reader && !(needle && text.includes(needle))) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    text +=
      typeof value === "string"
        ? value
        : decoder.decode(value, { stream: true });
  }
  if (needle) {
    await reader?.cancel();
  }

  return text;
};

const resume = async (
  token: string,
  chatId: string,
  afterMessageId: string
): Promise<string> =>
  await readStream(
    await getStreamRoute(
      new Request(
        `${ORIGIN}/api/v1/chats/${chatId}/stream?afterMessageId=${afterMessageId}`,
        { headers: { authorization: `Bearer ${token}` } }
      ),
      { params: Promise.resolve({ chatId }) }
    )
  );

type MessagePage = {
  items: {
    id: string;
    role: string;
    parts: { type: string; text?: string }[];
  }[];
};

const readMessages = async (
  token: string,
  chatId: string
): Promise<MessagePage["items"]> => {
  const answer = await api("GET", `/chats/${chatId}/messages`, { token });

  return (answer.body as MessagePage).items;
};

const countDebits = async (userId: string): Promise<number> =>
  (
    await db
      .select()
      .from(transaction)
      .where(
        and(eq(transaction.userId, userId), eq(transaction.type, "usage_debit"))
      )
  ).length;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("the mobile app's sitting over API v1", () => {
  it("survives a lost connection and charges each model call once", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", "");
    vi.stubEnv("KV_URL", "");
    await resetMoneyTables();
    await seedCurrency();
    await seedFxRate(90);
    vi.spyOn(myProvider, "languageModel").mockReturnValue(model);
    // Nothing leaves the process; only the price catalog answers.
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).includes("models.dev")
        ? Promise.resolve(Response.json(PRICE_CATALOG))
        : Promise.reject(new Error("no network"))
    );
    const { userId, token } = await signIn();
    const chatId = randomUUID();
    const question = {
      id: randomUUID(),
      role: "user",
      parts: [{ type: "text", text: "hello" }],
    };
    const turn = (trigger: "submit" | "regenerate") => ({
      turnId: randomUUID(),
      trigger,
      modelId: DEFAULT_CHAT_MODEL,
      webSearch: false,
      message: question,
    });

    // Act: the connection is lost in the middle of the answer.
    const connection = new AbortController();
    const first = await sendTurn(
      token,
      chatId,
      turn("submit"),
      connection.signal
    );
    await readStream(first, "The first half");
    connection.abort();

    // Assert: resume gives the stored, interrupted answer.
    const resumed = await vi.waitFor(async () => {
      const stream = await resume(token, chatId, question.id);
      expect(stream).toContain('"state":"finished"');
      return stream;
    }, STOPPED_TURN_TIMEOUT_MS);
    expect(resumed).toContain("data-appendMessage");
    expect(resumed).toContain("The first half");
    expect(resumed).toContain("data-interrupted");
    expect(await countDebits(userId)).toBe(1);

    // Act and assert: sending the message again is refused and costs nothing.
    const resent = await sendTurn(token, chatId, turn("submit"));
    expect(resent.status).toBe(409);
    expect(await resent.json()).toMatchObject({
      data: { reason: "message_already_sent" },
    });

    // Act and assert: the user's retry replaces the answer; its repeat is refused.
    const retry = turn("regenerate");
    const retried = await sendTurn(token, chatId, retry);
    expect(await readStream(retried)).toContain("The whole answer");
    const repeated = await sendTurn(token, chatId, retry);
    expect(repeated.status).toBe(409);
    expect(await repeated.json()).toMatchObject({
      data: { reason: "turn_already_exists" },
    });
    const messages = await vi.waitFor(async () => {
      const items = await readMessages(token, chatId);
      expect(items.map((item) => item.role)).toEqual(["assistant", "user"]);
      expect(items[0].parts).toContainEqual(
        expect.objectContaining({ type: "text", text: "The whole answer" })
      );
      return items;
    });

    await vi.waitFor(async () => {
      expect(await countDebits(userId)).toBe(2);
    });

    // Act and assert: rename and report the answer.
    const renamed = await api("PATCH", `/chats/${chatId}`, {
      token,
      body: { title: "My chat" },
    });
    expect(renamed.body).toMatchObject({ title: "My chat" });
    const reported = await api(
      "POST",
      `/chats/${chatId}/messages/${messages[0].id}/report`,
      { token, body: { reason: "other" } }
    );
    expect(reported.status).toBe(204);
    expect(
      await db
        .select()
        .from(messageReport)
        .where(eq(messageReport.userId, userId))
    ).toHaveLength(1);

    // Nothing since the retry called the model or charged.
    expect(model.doStreamCalls).toHaveLength(2);
    expect(await countDebits(userId)).toBe(2);
  });
});
