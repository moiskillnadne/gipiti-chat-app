import { after } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getStreamRoute } from "@/app/api/v1/chats/[chatId]/stream/route";
import { POST as postStopRoute } from "@/app/api/v1/chats/[chatId]/turns/[turnId]/stop/route";
import { POST as postTurnRoute } from "@/app/api/v1/chats/[chatId]/turns/route";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";

type ObservedTurnContext = {
  turnOutcome?: string;
  turnSettlement: { resolve: () => void };
};

const mocks = vi.hoisted(() => ({
  getCookieSessionUserId: vi.fn(),
  resolveBearerSession: vi.fn(),
  checkChatRateLimit: vi.fn(),
  acquireTurnSlot: vi.fn(),
  releaseTurnSlot: vi.fn(),
  checkTurnBalance: vi.fn(),
  canGetEmailBonus: vi.fn(),
  getChatById: vi.fn(),
  getMessagesByChatId: vi.fn(),
  getMessageOutlineByChatId: vi.fn(),
  getLatestStreamByChatId: vi.fn(),
  saveChat: vi.fn(),
  saveMessages: vi.fn(),
  insertNewMessage: vi.fn(),
  createChatWithMessage: vi.fn(),
  createStreamId: vi.fn(),
  incrementProjectUsage: vi.fn(),
  scheduleMessageMemoryPass: vi.fn(),
  runTextChat: vi.fn<(ctx: ObservedTurnContext) => Promise<void>>(),
  requestChatStop: vi.fn(),
  pinChatModel: vi.fn(),
}));

// Safety net: nothing below may reach a real database.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("next/server", async () => {
  const actual =
    await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: vi.fn() };
});
vi.mock("@vercel/functions", () => ({ geolocation: () => ({}) }));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: mocks.getCookieSessionUserId,
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: mocks.resolveBearerSession,
}));
vi.mock("@/server/http/record-user-activity", () => ({
  recordUserActivity: vi.fn(),
}));
vi.mock("@/server/http/rate-limit", () => ({
  checkChatRateLimit: mocks.checkChatRateLimit,
}));
vi.mock("@/server/http/schedule-memory-pass", () => ({
  scheduleMessageMemoryPass: mocks.scheduleMessageMemoryPass,
}));
vi.mock("@/server/http/read-chat-questions-flag", () => ({
  readChatQuestionsFlag: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/server/http/read-claude-thought-titles-flag", () => ({
  readClaudeThoughtTitlesFlag: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/server/http/read-enabled-integrations", () => ({
  readEnabledIntegrations: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/modules/integrations/turn-integrations", () => ({
  listTurnIntegrations: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/modules/integrations/apply-action-outcomes", () => ({
  applyActionOutcomes: (messages: unknown) => Promise.resolve(messages),
}));
vi.mock("@/app/(chat)/api/chat/_lib/load-turn-memory", () => ({
  loadTurnMemory: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/server/modules/billing/turn-slots", async () => {
  const actual = await vi.importActual<
    typeof import("@/server/modules/billing/turn-slots")
  >("@/server/modules/billing/turn-slots");
  return { ...actual, acquireTurnSlot: mocks.acquireTurnSlot };
});
vi.mock("@/server/modules/billing/turn-balance", () => ({
  checkTurnBalance: mocks.checkTurnBalance,
}));
vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: mocks.canGetEmailBonus,
}));
vi.mock("@/lib/ai/generate-chat-title", () => ({
  generateTitleFromUserMessage: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/get-last-assistant-model-id", () => ({
  getLastAssistantModelId: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/server/modules/chat/queries/pin-chat-model", () => ({
  pinChatModel: mocks.pinChatModel,
}));
vi.mock("@/server/modules/chat/queries/get-chat-by-id", () => ({
  getChatById: mocks.getChatById,
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: mocks.getMessagesByChatId,
}));
vi.mock("@/server/modules/chat/queries/get-message-outline-by-chat-id", () => ({
  getMessageOutlineByChatId: mocks.getMessageOutlineByChatId,
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-ids-in-chat", () => ({
  getMessagesByIdsInChat: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/modules/chat/queries/get-latest-stream-by-chat-id", () => ({
  getLatestStreamByChatId: mocks.getLatestStreamByChatId,
}));
vi.mock("@/server/modules/chat/queries/save-chat", () => ({
  saveChat: mocks.saveChat,
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: mocks.saveMessages,
  insertNewMessage: mocks.insertNewMessage,
  touchProjectChats: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/create-chat-with-message", () => ({
  createChatWithMessage: mocks.createChatWithMessage,
}));
vi.mock("@/server/modules/chat/queries/create-stream-id", () => ({
  createStreamId: mocks.createStreamId,
}));
vi.mock("@/server/modules/projects/queries/get-project-by-id", () => ({
  getProjectById: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/increment-project-usage", () => ({
  incrementProjectUsage: mocks.incrementProjectUsage,
}));
vi.mock("@/app/(chat)/api/chat/_lib/handlers/text-chat", () => ({
  runTextChat: mocks.runTextChat,
}));
vi.mock("@/app/(chat)/api/chat/_lib/persist-assistant-turn", () => ({
  persistAssistantTurn: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/(chat)/api/chat/_lib/stream-context", () => ({
  getStreamContext: () => null,
}));
vi.mock("@/app/(chat)/api/chat/_lib/stop-signal", () => ({
  watchChatStop: () => () => Promise.resolve(),
  requestChatStop: mocks.requestChatStop,
}));

const CHAT_ID = "3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";
const MESSAGE_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const chatParams = { params: Promise.resolve({ chatId: CHAT_ID }) };

type TurnOverrides = {
  turnId?: string;
  trigger?: string;
  modelId?: string;
  text?: string;
};

const turnRequest = (
  {
    turnId = crypto.randomUUID(),
    trigger = "submit",
    modelId = DEFAULT_CHAT_MODEL,
    text = "hello",
  }: TurnOverrides = {},
  headers: Record<string, string> = { authorization: "Bearer token" }
): Request =>
  new Request(`http://localhost/api/v1/chats/${CHAT_ID}/turns`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({
      turnId,
      trigger,
      modelId,
      message: {
        id: MESSAGE_ID,
        role: "user",
        parts: [{ type: "text", text }],
      },
      someFutureField: true,
    }),
  });

/** The routes answer string chunks, which `Response#text` refuses in Node. */
const readText = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    text +=
      typeof value === "string"
        ? value
        : decoder.decode(value, { stream: true });
  }
  return text;
};

const postTurn = async (
  overrides?: TurnOverrides,
  headers?: Record<string, string>
): Promise<{ status: number; reason?: string; data?: unknown }> => {
  const response = await postTurnRoute(
    turnRequest(overrides, headers),
    chatParams
  );
  const text = await readText(response);
  if (response.status === 200) {
    return { status: 200 };
  }
  const { data } = JSON.parse(text);
  return { status: response.status, reason: data?.reason, data };
};

const ownChat = {
  id: CHAT_ID,
  userId: "user-1",
  modelId: DEFAULT_CHAT_MODEL,
  projectId: null,
};

const storedMessage = {
  id: MESSAGE_ID,
  chatId: CHAT_ID,
  role: "user",
  parts: [{ type: "text", text: "hello" }],
  attachments: [],
  createdAt: new Date("2026-12-01T00:00:00Z"),
  modelId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "info").mockReturnValue(undefined);
  vi.spyOn(console, "log").mockReturnValue(undefined);
  mocks.resolveBearerSession.mockResolvedValue({
    userId: "user-1",
    sessionId: "session-1",
  });
  mocks.getCookieSessionUserId.mockResolvedValue(null);
  mocks.checkChatRateLimit.mockResolvedValue({ success: true });
  mocks.releaseTurnSlot.mockResolvedValue(undefined);
  mocks.acquireTurnSlot.mockResolvedValue({
    release: mocks.releaseTurnSlot,
    whenReleased: Promise.resolve(),
  });
  mocks.checkTurnBalance.mockResolvedValue({ isSufficient: true });
  mocks.canGetEmailBonus.mockResolvedValue(false);
  mocks.getChatById.mockResolvedValue(null);
  mocks.getMessagesByChatId.mockResolvedValue([]);
  mocks.getMessageOutlineByChatId.mockResolvedValue([]);
  mocks.getLatestStreamByChatId.mockResolvedValue(null);
  mocks.createChatWithMessage.mockResolvedValue("created");
  mocks.insertNewMessage.mockResolvedValue(true);
  mocks.runTextChat.mockImplementation((ctx) => {
    ctx.turnOutcome = "completed";
    ctx.turnSettlement.resolve();
    return Promise.resolve();
  });
});

describe("POST /api/v1/chats/{chatId}/turns: who may call", () => {
  it("answers every outcome with no-store", async () => {
    const answered = await postTurnRoute(turnRequest(), chatParams);
    const refused = await postTurnRoute(turnRequest({}, {}), chatParams);

    expect(answered.headers.get("cache-control")).toBe("no-store");
    expect(refused.headers.get("cache-control")).toBe("no-store");
    expect(answered.headers.get("x-request-id")).toBeTruthy();
    expect(refused.headers.get("x-request-id")).toBeTruthy();
  });

  it.each([
    [{}, 401, "not_authenticated"],
    [{ authorization: "Basic abc" }, 401, "unsupported_authorization"],
  ])("refuses %o", async (headers, status, reason) => {
    expect(await postTurn({}, headers)).toMatchObject({ status, reason });
    expect(mocks.checkChatRateLimit).not.toHaveBeenCalled();
  });

  it("refuses a bearer token that proves nothing", async () => {
    mocks.resolveBearerSession.mockResolvedValue(null);

    expect(await postTurn()).toMatchObject({
      status: 401,
      reason: "invalid_token",
    });
  });

  it("asks a cookie caller for the same-origin proof", async () => {
    mocks.getCookieSessionUserId.mockResolvedValue("user-1");

    expect(await postTurn({}, {})).toMatchObject({
      status: 403,
      reason: "cross_site_request",
    });
    expect(await postTurn({}, { "sec-fetch-site": "same-origin" })).toEqual({
      status: 200,
    });
  });
});

describe("POST /api/v1/chats/{chatId}/turns: refusals", () => {
  it.each([
    [{ turnId: "nope" }, "invalid_request"],
    [{ modelId: "no-such-model" }, "invalid_request"],
    [{ trigger: "retry" }, "invalid_request"],
    [{ text: "x".repeat(50_001) }, "message_too_long"],
  ])("answers 400 to %#", async (overrides, reason) => {
    expect(await postTurn(overrides)).toMatchObject({ status: 400, reason });
  });

  it("answers another user's chat like a missing one", async () => {
    mocks.getChatById.mockResolvedValue({ ...ownChat, userId: "user-2" });

    expect(await postTurn()).toMatchObject({
      status: 404,
      reason: "chat_not_found",
    });
    expect(mocks.insertNewMessage).not.toHaveBeenCalled();
    expect(mocks.releaseTurnSlot).toHaveBeenCalled();
  });

  it("answers 429 too_many_requests and too_many_turns", async () => {
    const turnId = crypto.randomUUID();
    mocks.checkChatRateLimit.mockResolvedValueOnce({ success: false });
    expect(await postTurn({ turnId })).toMatchObject({
      status: 429,
      reason: "too_many_requests",
    });

    mocks.acquireTurnSlot.mockResolvedValueOnce(null);
    expect(await postTurn({ turnId })).toMatchObject({
      status: 429,
      reason: "too_many_turns",
    });

    // The claim of a refused turn is given back: the same turn id runs.
    expect(await postTurn({ turnId })).toEqual({ status: 200 });
  });

  it("answers 402, offers the email bonus and gives the turn id back", async () => {
    const turnId = crypto.randomUUID();
    mocks.checkTurnBalance.mockResolvedValueOnce({ isSufficient: false });
    mocks.canGetEmailBonus.mockResolvedValueOnce(true);

    const refused = await postTurn({ turnId });

    expect(refused).toMatchObject({
      status: 402,
      data: { reason: "insufficient_balance", isEmailBonusOffered: true },
    });
    expect(mocks.runTextChat).not.toHaveBeenCalled();
    expect(await postTurn({ turnId })).toEqual({ status: 200 });
  });

  it("answers 409 chat_mode_conflict", async () => {
    mocks.getChatById.mockResolvedValue({
      ...ownChat,
      modelId: "veo-3.1-fast",
    });

    expect(await postTurn()).toMatchObject({
      status: 409,
      reason: "chat_mode_conflict",
    });
  });

  it("answers 500 without detail", async () => {
    mocks.createChatWithMessage.mockRejectedValue(new Error("secret detail"));

    const response = await postTurnRoute(turnRequest(), chatParams);

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
  });
});

describe("POST /api/v1/chats/{chatId}/turns: one turn, one charge", () => {
  it("keeps the turn id once the model may have been called", async () => {
    const turnId = crypto.randomUUID();
    mocks.runTextChat.mockImplementationOnce((ctx) => {
      ctx.turnSettlement.resolve();
      return Promise.reject(new Error("provider failed"));
    });

    await postTurn({ turnId });

    expect(await postTurn({ turnId })).toMatchObject({
      status: 409,
      reason: "turn_already_exists",
    });
    expect(mocks.runTextChat).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["of an existing chat", ownChat],
    ["of a new chat", null],
  ])("leaves nothing behind for a sent message %s", async (_label, chat) => {
    mocks.getChatById.mockResolvedValue(chat);
    mocks.insertNewMessage.mockResolvedValue(false);
    mocks.createChatWithMessage.mockResolvedValue("message_taken");

    expect(await postTurn()).toMatchObject({
      status: 409,
      reason: "message_already_sent",
    });

    for (const lasting of [
      mocks.createStreamId,
      mocks.saveChat,
      mocks.saveMessages,
      mocks.incrementProjectUsage,
      mocks.scheduleMessageMemoryPass,
      mocks.runTextChat,
    ]) {
      expect(lasting).not.toHaveBeenCalled();
    }
    // Only the slot's keep-alive: no title job.
    expect(vi.mocked(after)).toHaveBeenCalledTimes(1);
    expect(mocks.releaseTurnSlot).toHaveBeenCalled();
  });

  it("regenerates a stored message without creating anything", async () => {
    mocks.getChatById.mockResolvedValue(ownChat);
    mocks.getMessageOutlineByChatId.mockResolvedValue([storedMessage]);
    mocks.getMessagesByChatId.mockResolvedValue([storedMessage]);

    expect(await postTurn({ trigger: "regenerate" })).toEqual({ status: 200 });

    expect(mocks.insertNewMessage).not.toHaveBeenCalled();
    expect(mocks.saveMessages).not.toHaveBeenCalled();
    expect(mocks.createStreamId).toHaveBeenCalledTimes(1);
  });

  it("refuses to regenerate a question that is not the last one", async () => {
    const turnId = crypto.randomUUID();
    const later = { ...storedMessage, id: crypto.randomUUID() };
    mocks.getChatById.mockResolvedValue({ ...ownChat, modelId: null });
    mocks.getMessageOutlineByChatId.mockResolvedValue([storedMessage, later]);
    mocks.getMessagesByChatId.mockResolvedValue([storedMessage, later]);

    for (let attempt = 0; attempt < 2; attempt++) {
      // The second one too: the turn id was given back.
      expect(await postTurn({ turnId, trigger: "regenerate" })).toMatchObject({
        status: 409,
        reason: "message_not_last",
      });
    }
    expect(mocks.pinChatModel).not.toHaveBeenCalled();
    expect(mocks.createStreamId).not.toHaveBeenCalled();
    expect(mocks.incrementProjectUsage).not.toHaveBeenCalled();
    expect(mocks.scheduleMessageMemoryPass).not.toHaveBeenCalled();
    expect(mocks.runTextChat).not.toHaveBeenCalled();
  });

  it("refuses when a later question arrives while the turn is prepared", async () => {
    const later = { ...storedMessage, id: crypto.randomUUID() };
    mocks.getChatById.mockResolvedValue(ownChat);
    mocks.getMessageOutlineByChatId.mockResolvedValue([storedMessage]);
    mocks.getMessagesByChatId.mockResolvedValue([storedMessage, later]);

    expect(await postTurn({ trigger: "regenerate" })).toMatchObject({
      reason: "message_not_last",
    });
    expect(mocks.createStreamId).not.toHaveBeenCalled();
  });

  it.each([
    ["message_not_found", ownChat],
    ["chat_not_found", null],
  ])("refuses a regenerate with %s", async (reason, chat) => {
    mocks.getChatById.mockResolvedValue(chat);

    expect(await postTurn({ trigger: "regenerate" })).toMatchObject({
      status: 404,
      reason,
    });
    expect(mocks.createStreamId).not.toHaveBeenCalled();
    expect(mocks.runTextChat).not.toHaveBeenCalled();
  });
});

const getStream = (query = ""): Promise<Response> =>
  getStreamRoute(
    new Request(`http://localhost/api/v1/chats/${CHAT_ID}/stream${query}`, {
      headers: { authorization: "Bearer token" },
    }),
    chatParams
  );

describe("GET /api/v1/chats/{chatId}/stream", () => {
  it("answers 204 when there is nothing to resume", async () => {
    mocks.getChatById.mockResolvedValue(ownChat);

    const response = await getStream();

    expect(response.status).toBe(204);
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  it("answers 404 for another user's chat", async () => {
    mocks.getChatById.mockResolvedValue({ ...ownChat, userId: "user-2" });

    const response = await getStream(`?afterMessageId=${MESSAGE_ID}`);

    expect(response.status).toBe(404);
  });

  it("says not_stored for a chat that does not exist yet", async () => {
    const response = await getStream(`?afterMessageId=${MESSAGE_ID}`);

    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await readText(response)).toContain('"state":"not_stored"');
  });
});

describe("POST /api/v1/chats/{chatId}/turns/{turnId}/stop", () => {
  const turnId = "11111111-2222-4333-8444-555555555555";
  const stop = (): Promise<Response> =>
    postStopRoute(
      new Request("http://localhost/api/v1/stop", {
        method: "POST",
        headers: { authorization: "Bearer token" },
      }),
      { params: Promise.resolve({ chatId: CHAT_ID, turnId }) }
    );

  it("accepts an early stop of a chat not saved yet", async () => {
    expect((await stop()).status).toBe(204);
    expect(mocks.requestChatStop).toHaveBeenCalledWith({
      userId: "user-1",
      chatId: CHAT_ID,
      turnId,
    });
  });

  it("answers 404 for another user's chat", async () => {
    mocks.getChatById.mockResolvedValue({ ...ownChat, userId: "user-2" });

    expect((await stop()).status).toBe(404);
    expect(mocks.requestChatStop).not.toHaveBeenCalled();
  });
});

describe("an outdated app on the chat routes", () => {
  const headers = {
    authorization: "Bearer token",
    "x-client-platform": "android",
    "x-client-version": "1.0.0",
  };
  const turnId = "11111111-2222-4333-8444-555555555555";

  beforeEach(() => {
    vi.stubEnv("APP_ANDROID_MIN_SUPPORTED_VERSION", "1.2.0");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["turns", () => postTurnRoute(turnRequest({}, headers), chatParams)],
    [
      "stream",
      () =>
        getStreamRoute(
          new Request("http://localhost/api/v1/stream", { headers }),
          chatParams
        ),
    ],
    [
      "stop",
      () =>
        postStopRoute(
          new Request("http://localhost/api/v1/stop", {
            method: "POST",
            headers,
          }),
          { params: Promise.resolve({ chatId: CHAT_ID, turnId }) }
        ),
    ],
  ])("gets 426 from %s before it is identified", async (_route, send) => {
    const response = await send();

    expect(response.status).toBe(426);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(JSON.parse(await readText(response))).toMatchObject({
      code: "UPGRADE_REQUIRED",
      data: { reason: "client_too_old", minSupportedVersion: "1.2.0" },
    });
    expect(mocks.resolveBearerSession).not.toHaveBeenCalled();
    expect(mocks.requestChatStop).not.toHaveBeenCalled();
    expect(mocks.insertNewMessage).not.toHaveBeenCalled();
  });
});
