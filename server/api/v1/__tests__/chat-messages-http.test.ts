import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { decodeCursor } from "@/server/api/_kit/pagination";
import { chatsRouter } from "@/server/api/v1/chats/router";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { listMessages } from "@/server/modules/chat/list-messages";
import { moveChat } from "@/server/modules/chat/move-chat";

// The handler, the router, the schemas and the mappers are real; the chat
// services and what reaches outside the process are replaced.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn(),
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: vi.fn(),
}));
vi.mock("@/server/modules/chat/list-messages", () => ({
  listMessages: vi.fn(),
}));
vi.mock("@/server/modules/chat/move-chat", () => ({ moveChat: vi.fn() }));
vi.mock("@/server/http/schedule-memory-pass", () => ({
  scheduleMovedChatMemoryPass: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const CHAT_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const MESSAGE_ID = "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f";
const CREATED_AT_TEXT = "2026-03-04 05:06:07.123456";

const handlers = createHandler({ chats: chatsRouter }, { prefix: "/api/v1" });

const call = (
  method: "GET" | "PATCH",
  path: string,
  body?: unknown
): Promise<Response> =>
  handlers[method](
    new Request(`https://gipiti.test/api/v1${path}`, {
      method,
      headers: {
        authorization: "Bearer header.payload.signature",
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );

const makeRow = (parts: unknown) => ({
  id: MESSAGE_ID,
  role: "assistant",
  parts,
  modelId: "gpt-5",
  createdAt: new Date("2026-03-04T05:06:07.123Z"),
  createdAtText: CREATED_AT_TEXT,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveBearerSession).mockResolvedValue({
    userId: USER_ID,
    sessionId: "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d",
  });
});

describe("GET /chats/{chatId}/messages", () => {
  it("answers 200 for stored junk, with a cursor at the last message", async () => {
    // Arrange
    vi.mocked(listMessages).mockResolvedValue({
      status: "ok",
      messages: [
        makeRow([null, 1, { type: "text", text: 2 }, { type: "new-kind" }]),
        makeRow({ not: "a list" }),
      ],
      hasMore: true,
      actionStates: new Map(),
    });

    // Act
    const response = await call("GET", `/chats/${CHAT_ID}/messages?limit=2`);

    // Assert
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.items).toHaveLength(2);
    expect(body.items[0].parts).toHaveLength(4);
    expect(body.items[0]).toMatchObject({
      id: MESSAGE_ID,
      role: "assistant",
      createdAt: "2026-03-04T05:06:07.123Z",
      modelId: "gpt-5",
    });
    expect(decodeCursor(body.nextCursor)).toEqual({
      status: "ok",
      position: { createdAt: CREATED_AT_TEXT, id: MESSAGE_ID },
    });
    expect(listMessages).toHaveBeenCalledWith({
      userId: USER_ID,
      chatId: CHAT_ID,
      limit: 2,
      after: null,
    });
  });

  it("answers a message whose stored id is not an RFC 9562 one", async () => {
    // Arrange: zod 3 accepted such an id when the message was saved.
    const id = "11111111-1111-1111-1111-111111111111";
    vi.mocked(listMessages).mockResolvedValue({
      status: "ok",
      messages: [{ ...makeRow([]), id }],
      hasMore: true,
      actionStates: new Map(),
    });

    // Act
    const response = await call("GET", `/chats/${CHAT_ID}/messages`);
    const body = await response.json();
    await call("GET", `/chats/${CHAT_ID}/messages?cursor=${body.nextCursor}`);

    // Assert
    expect(response.status).toBe(200);
    expect(body.items[0].id).toBe(id);
    expect(vi.mocked(listMessages).mock.calls[1][0].after).toEqual({
      createdAt: CREATED_AT_TEXT,
      id,
    });
  });

  it("answers 404 for a missing or another user's chat", async () => {
    vi.mocked(listMessages).mockResolvedValue({ status: "chat_not_found" });

    const response = await call("GET", `/chats/${CHAT_ID}/messages`);

    expect(response.status).toBe(404);
  });

  it("answers 400 invalid_cursor for a cursor it did not give", async () => {
    const response = await call("GET", `/chats/${CHAT_ID}/messages?cursor=zz`);

    expect(response.status).toBe(400);
    expect((await response.json()).data.reason).toBe("invalid_cursor");
    expect(listMessages).not.toHaveBeenCalled();
  });
});

describe("PATCH /chats/{chatId} with a title", () => {
  beforeEach(() => {
    vi.mocked(moveChat).mockResolvedValue({
      status: "ok",
      hasChangedProject: false,
      chat: {
        id: CHAT_ID,
        title: "New name",
        createdAt: new Date("2026-03-04T05:06:07.123Z"),
        projectId: null,
        lastMessageAt: null,
        modelId: "gpt-5",
      },
    });
  });

  it("passes the trimmed title alone and answers the chat with its model", async () => {
    const response = await call("PATCH", `/chats/${CHAT_ID}`, {
      title: "  New name  ",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      title: "New name",
      modelId: "gpt-5",
    });
    expect(vi.mocked(moveChat).mock.calls[0][0]).toEqual({
      userId: USER_ID,
      chatId: CHAT_ID,
      title: "New name",
    });
  });

  it.each([
    {},
    { title: "   " },
    { title: "a".repeat(201) },
    { title: "a\u0000b" },
    { title: null },
  ])("answers 400 for %j and changes nothing", async (body) => {
    const response = await call("PATCH", `/chats/${CHAT_ID}`, body);

    expect(response.status).toBe(400);
    expect(moveChat).not.toHaveBeenCalled();
  });
});
