/**
 * One turn, one stored message, one model call, one charge: two identical v1
 * requests at the same moment, against the real database. Only the model is a
 * stand-in.
 */
import { randomUUID } from "node:crypto";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { and, eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { POST as postTurnRoute } from "@/app/api/v1/chats/[chatId]/turns/route";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { myProvider } from "@/lib/ai/providers";
import { db } from "@/server/db/connection";
import { chat, message, stream, transaction, user } from "@/server/db/schema";
import { issueTokenPair } from "@/server/modules/auth/sessions";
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

const BALANCE_MINOR = 100_000;

const answerModel = () =>
  new MockLanguageModelV4({
    doStream: () =>
      Promise.resolve({
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start" as const, id: "text-1" },
            { type: "text-delta" as const, id: "text-1", delta: "ok" },
            { type: "text-end" as const, id: "text-1" },
            {
              type: "finish" as const,
              finishReason: { unified: "stop" as const, raw: "stop" },
              // What the gateway charged: the turn is billed from it.
              providerMetadata: { gateway: { cost: "0.01" } },
              usage: {
                inputTokens: {
                  total: 1000,
                  noCache: 1000,
                  cacheRead: 0,
                  cacheWrite: 0,
                },
                outputTokens: { total: 500, text: 500, reasoning: 0 },
              },
            },
          ],
        }),
      }),
  });

type TurnBody = {
  turnId: string;
  trigger: "submit" | "regenerate";
  modelId: string;
  webSearch: boolean;
  message: { id: string; role: "user"; parts: unknown[] };
};

const turnBody = (): TurnBody => ({
  turnId: randomUUID(),
  trigger: "submit",
  modelId: DEFAULT_CHAT_MODEL,
  webSearch: false,
  message: {
    id: randomUUID(),
    role: "user",
    parts: [{ type: "text", text: "hello" }],
  },
});

/** Sends a turn and reads the whole answer; the status is all the test needs. */
const sendTurn = async (
  accessToken: string,
  chatId: string,
  body: TurnBody
): Promise<number> => {
  const response = await postTurnRoute(
    new Request(`http://localhost/api/v1/chats/${chatId}/turns`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ chatId }) }
  );
  const reader = response.body?.getReader();
  let isDone = !reader;
  while (reader && !isDone) {
    ({ done: isDone } = await reader.read());
  }
  return response.status;
};

const signIn = async (): Promise<{ userId: string; accessToken: string }> => {
  const userId = await seedUserWithBalance({ topupAmount: BALANCE_MINOR });
  const [{ tokenVersion }] = await db
    .select({ tokenVersion: user.tokenVersion })
    .from(user)
    .where(eq(user.id, userId));
  const tokens = await issueTokenPair({
    userId,
    tokenVersion,
    client: { platform: "ios" },
    ip: null,
  });
  if (!tokens) {
    throw new Error("no session");
  }
  return { userId, accessToken: tokens.accessToken };
};

const countRows = async (
  userId: string,
  chatId: string
): Promise<{
  questions: number;
  chats: number;
  streams: number;
  debits: number;
}> => ({
  questions: (
    await db
      .select()
      .from(message)
      .where(and(eq(message.chatId, chatId), eq(message.role, "user")))
  ).length,
  chats: (await db.select().from(chat).where(eq(chat.userId, userId))).length,
  streams: (await db.select().from(stream).where(eq(stream.chatId, chatId)))
    .length,
  debits: (
    await db
      .select()
      .from(transaction)
      .where(
        and(eq(transaction.userId, userId), eq(transaction.type, "usage_debit"))
      )
  ).length,
});

const model = answerModel();

beforeEach(async () => {
  await resetMoneyTables();
  await seedCurrency();
  await seedFxRate(90);
  model.doStreamCalls.length = 0;
  vi.spyOn(myProvider, "languageModel").mockReturnValue(model);
  // The price catalog is fetched over HTTP; the bundled one serves.
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("v1 chat turn: a repeated request", () => {
  it.each([
    ["with one turn id", () => ({})],
    ["with two turn ids", () => ({ turnId: randomUUID() })],
  ])("two identical submits %s make one turn", async (_label, vary) => {
    // Arrange
    const { userId, accessToken } = await signIn();
    const chatId = randomUUID();
    const body = turnBody();

    // Act
    const statuses = await Promise.all([
      sendTurn(accessToken, chatId, body),
      sendTurn(accessToken, chatId, { ...body, ...vary() }),
    ]);

    // Assert
    expect(statuses.sort()).toEqual([200, 409]);
    expect(model.doStreamCalls).toHaveLength(1);
    await vi.waitFor(async () => {
      expect(await countRows(userId, chatId)).toEqual({
        questions: 1,
        chats: 1,
        streams: 1,
        debits: 1,
      });
    });
  });

  it("two identical regenerates make one more turn", async () => {
    // Arrange
    const { userId, accessToken } = await signIn();
    const chatId = randomUUID();
    const body = turnBody();
    await sendTurn(accessToken, chatId, body);
    const again: TurnBody = {
      ...body,
      turnId: randomUUID(),
      trigger: "regenerate",
    };

    // Act
    const statuses = await Promise.all([
      sendTurn(accessToken, chatId, again),
      sendTurn(accessToken, chatId, again),
    ]);

    // Assert
    expect(statuses.sort()).toEqual([200, 409]);
    expect(model.doStreamCalls).toHaveLength(2);
    await vi.waitFor(async () => {
      expect(await countRows(userId, chatId)).toMatchObject({
        questions: 1,
        streams: 2,
        debits: 2,
      });
    });
  });

  it("takes an edited message again after it was deleted", async () => {
    // Arrange
    const { userId, accessToken } = await signIn();
    const chatId = randomUUID();
    const body = turnBody();
    await sendTurn(accessToken, chatId, body);
    await db.delete(message).where(eq(message.chatId, chatId));

    // Act
    const status = await sendTurn(accessToken, chatId, {
      ...body,
      turnId: randomUUID(),
    });

    // Assert
    expect(status).toBe(200);
    expect(await countRows(userId, chatId)).toMatchObject({ questions: 1 });
  });

  it("refuses a message id of another chat and leaves no chat behind", async () => {
    // Arrange
    const owner = await signIn();
    const other = await signIn();
    const body = turnBody();
    await sendTurn(owner.accessToken, randomUUID(), body);
    const chatId = randomUUID();

    // Act
    const status = await sendTurn(other.accessToken, chatId, {
      ...body,
      turnId: randomUUID(),
    });

    // Assert
    expect(status).toBe(409);
    expect(await countRows(other.userId, chatId)).toEqual({
      questions: 0,
      chats: 0,
      streams: 0,
      debits: 0,
    });
  });
});
