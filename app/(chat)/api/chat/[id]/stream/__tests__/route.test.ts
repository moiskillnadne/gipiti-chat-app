import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  authMock,
  getChatByIdMock,
  getMessagesByChatIdMock,
  getLatestStreamByChatIdMock,
  getStreamContextMock,
} = vi.hoisted(() => ({
  authMock: vi.fn(),
  getChatByIdMock: vi.fn(),
  getMessagesByChatIdMock: vi.fn(),
  getLatestStreamByChatIdMock: vi.fn(),
  getStreamContextMock: vi.fn(),
}));

vi.mock("@/server/modules/auth/next-auth", () => ({ auth: authMock }));
vi.mock("@/server/modules/chat/queries/get-chat-by-id", () => ({
  getChatById: getChatByIdMock,
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: getMessagesByChatIdMock,
}));
vi.mock("@/server/modules/chat/queries/get-latest-stream-by-chat-id", () => ({
  getLatestStreamByChatId: getLatestStreamByChatIdMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/stream-context", () => ({
  getStreamContext: getStreamContextMock,
}));

import { GET } from "../route";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "user-1";
const USER_MESSAGE_ID = "22222222-2222-4222-8222-222222222222";

const callGet = (query = ""): Promise<Response> =>
  GET(new Request(`http://localhost/api/chat/${CHAT_ID}/stream${query}`), {
    params: Promise.resolve({ id: CHAT_ID }),
  });

/** Reads the string chunks of the SSE body (Response.text() refuses them). */
const readBody = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader();
  let text = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    text += typeof value === "string" ? value : new TextDecoder().decode(value);
  }
  return text;
};

const storedMessages = [
  {
    id: USER_MESSAGE_ID,
    role: "user",
    parts: [],
    modelId: null,
    createdAt: new Date("2026-01-01T12:00:00Z"),
  },
  {
    id: "a1",
    role: "assistant",
    parts: [{ type: "text", text: "hi" }],
    modelId: "some-model",
    createdAt: new Date("2026-01-01T12:01:00Z"),
  },
];

describe("GET /api/chat/[id]/stream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ user: { id: USER_ID } });
    getChatByIdMock.mockResolvedValue({ id: CHAT_ID, userId: USER_ID });
    getMessagesByChatIdMock.mockResolvedValue(storedMessages);
    getLatestStreamByChatIdMock.mockResolvedValue({
      id: "stream-1",
      createdAt: new Date("2026-01-01T12:00:00Z"),
    });
    getStreamContextMock.mockReturnValue(null);
  });

  it("answers 204 without Redis when there is no afterMessageId", async () => {
    const response = await callGet();

    expect(response.status).toBe(204);
    expect(authMock).not.toHaveBeenCalled();
  });

  it("answers 400 for an afterMessageId that is not a UUID", async () => {
    const response = await callGet("?afterMessageId=nope");

    expect(response.status).toBe(400);
  });

  it("answers 403 for another user's chat", async () => {
    getChatByIdMock.mockResolvedValue({ id: CHAT_ID, userId: "someone-else" });

    const response = await callGet(`?afterMessageId=${USER_MESSAGE_ID}`);

    expect(response.status).toBe(403);
  });

  it("answers 401 without a session, also without Redis", async () => {
    authMock.mockResolvedValue(null);

    const response = await callGet(`?afterMessageId=${USER_MESSAGE_ID}`);

    expect(response.status).toBe(401);
  });

  it("reports finished with the assistant message, without Redis", async () => {
    const response = await callGet(`?afterMessageId=${USER_MESSAGE_ID}`);
    const body = await readBody(response);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(body).toContain('"type":"data-resumeState"');
    expect(body).toContain('"state":"finished"');
    expect(body).toContain('"type":"data-appendMessage"');
    expect(body).toContain('"transient":true');
    // The appended message is a UI message with metadata, not the raw row.
    const appendLine = body
      .split("\n")
      .find((line) => line.includes("data-appendMessage"));
    const appended = JSON.parse(
      JSON.parse((appendLine ?? "").replace("data: ", "")).data
    );
    expect(appended.metadata.modelId).toBe("some-model");
    expect(appended.metadata.createdAt).toEqual(expect.any(String));
    expect(appended.chatId).toBeUndefined();
    expect(body.indexOf("data-resumeState")).toBeLessThan(
      body.indexOf("data-appendMessage")
    );
  });

  it("reports not_stored for a message the chat does not have", async () => {
    getMessagesByChatIdMock.mockResolvedValue([]);

    const body = await readBody(
      await callGet(`?afterMessageId=${USER_MESSAGE_ID}`)
    );

    expect(body).toContain('"state":"not_stored"');
    expect(body).not.toContain("data-appendMessage");
  });

  it("reports pending when no assistant message follows", async () => {
    getMessagesByChatIdMock.mockResolvedValue([storedMessages[0]]);

    const body = await readBody(
      await callGet(`?afterMessageId=${USER_MESSAGE_ID}`)
    );

    expect(body).toContain('"state":"pending"');
  });

  it("resumes a live stream exactly as before when there is one", async () => {
    const resumeExistingStream = vi.fn().mockResolvedValue(
      new ReadableStream<string>({
        start(controller) {
          controller.enqueue("data: live\n\n");
          controller.close();
        },
      })
    );
    getStreamContextMock.mockReturnValue({ resumeExistingStream });

    const response = await callGet(`?afterMessageId=${USER_MESSAGE_ID}`);
    const body = await readBody(response);

    expect(resumeExistingStream).toHaveBeenCalledWith("stream-1");
    expect(body).toBe("data: live\n\n");
    expect(getMessagesByChatIdMock).not.toHaveBeenCalled();
  });

  it("falls back to the state when the stream is finished", async () => {
    getStreamContextMock.mockReturnValue({
      resumeExistingStream: vi.fn().mockResolvedValue(null),
    });

    const body = await readBody(
      await callGet(`?afterMessageId=${USER_MESSAGE_ID}`)
    );

    expect(body).toContain('"state":"finished"');
  });

  it("falls back to the state when resuming throws", async () => {
    getStreamContextMock.mockReturnValue({
      resumeExistingStream: vi.fn().mockRejectedValue(new Error("ack")),
    });

    const body = await readBody(
      await callGet(`?afterMessageId=${USER_MESSAGE_ID}`)
    );

    expect(body).toContain('"state":"finished"');
  });

  it("answers the state when Redis is on and the chat has no stream rows", async () => {
    getStreamContextMock.mockReturnValue({ resumeExistingStream: vi.fn() });
    getLatestStreamByChatIdMock.mockResolvedValue(null);

    const body = await readBody(
      await callGet(`?afterMessageId=${USER_MESSAGE_ID}`)
    );

    expect(body).toContain('"state":"finished"');
  });

  it("keeps 404 for no stream rows without the parameter", async () => {
    getStreamContextMock.mockReturnValue({ resumeExistingStream: vi.fn() });
    getLatestStreamByChatIdMock.mockResolvedValue(null);

    const response = await callGet();

    expect(response.status).toBe(404);
  });

  it("answers the state when resuming resolves to undefined", async () => {
    getStreamContextMock.mockReturnValue({
      resumeExistingStream: vi.fn().mockResolvedValue(undefined),
    });

    const response = await callGet(`?afterMessageId=${USER_MESSAGE_ID}`);
    const body = await readBody(response);

    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(body).toContain('"state":"finished"');
  });

  it("is pending when the only answer is older than the latest turn", async () => {
    getLatestStreamByChatIdMock.mockResolvedValue({
      id: "stream-2",
      createdAt: new Date("2026-01-01T12:05:00Z"),
    });

    const body = await readBody(
      await callGet(`?afterMessageId=${USER_MESSAGE_ID}`)
    );

    expect(body).toContain('"state":"pending"');
    expect(body).not.toContain("data-appendMessage");
  });

  it("answers not_stored for a chat that does not exist yet", async () => {
    getChatByIdMock.mockResolvedValue(null);
    getMessagesByChatIdMock.mockResolvedValue([]);

    const response = await callGet(`?afterMessageId=${USER_MESSAGE_ID}`);
    const body = await readBody(response);

    expect(response.status).toBe(200);
    expect(body).toContain('"state":"not_stored"');
  });

  it("keeps 404 for a missing chat without the parameter", async () => {
    getChatByIdMock.mockResolvedValue(null);
    getStreamContextMock.mockReturnValue({ resumeExistingStream: vi.fn() });

    const response = await callGet();

    expect(response.status).toBe(404);
  });

  it("the live resume exit carries the event-stream content type", async () => {
    getStreamContextMock.mockReturnValue({
      resumeExistingStream: vi.fn().mockResolvedValue(
        new ReadableStream<string>({
          start(controller) {
            controller.close();
          },
        })
      ),
    });

    const response = await callGet();

    expect(response.headers.get("content-type")).toBe("text/event-stream");
  });

  it("keeps the 15-second replay without the parameter", async () => {
    getStreamContextMock.mockReturnValue({
      resumeExistingStream: vi.fn().mockResolvedValue(null),
    });
    getMessagesByChatIdMock.mockResolvedValue([
      { id: "a1", role: "assistant", parts: [], createdAt: new Date() },
    ]);

    const body = await readBody(await callGet());

    expect(body).toContain('"type":"data-appendMessage"');
    expect(body).not.toContain("data-resumeState");
  });
});
