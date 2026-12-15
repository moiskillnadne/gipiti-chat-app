import { after } from "next/server";
import type { Session } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as chatPost } from "@/app/(chat)/api/chat/route";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { auth } from "@/server/modules/auth/next-auth";

type HeldTurnSlot = {
  release: () => Promise<void>;
  whenReleased: Promise<void>;
};

type ObservedTurnContext = {
  turnOutcome?: string;
  turnSettlement: { resolve: () => void };
};

type ModeHandler = (ctx: ObservedTurnContext, writer: unknown) => Promise<void>;

const {
  checkChatRateLimitMock,
  acquireTurnSlotMock,
  checkTurnBalanceMock,
  getChatByIdMock,
  getStreamContextMock,
  runTextChatMock,
  runImageGenerationMock,
  runVideoGenerationMock,
} = vi.hoisted(() => ({
  checkChatRateLimitMock:
    vi.fn<(userId: string) => Promise<{ success: boolean }>>(),
  acquireTurnSlotMock: vi.fn<() => Promise<HeldTurnSlot | null>>(),
  checkTurnBalanceMock: vi.fn<() => Promise<unknown>>(),
  getChatByIdMock: vi.fn<() => Promise<null>>(),
  getStreamContextMock: vi.fn(),
  runTextChatMock: vi.fn<ModeHandler>(),
  runImageGenerationMock: vi.fn<ModeHandler>(),
  runVideoGenerationMock: vi.fn<ModeHandler>(),
}));

// Safety net: nothing below may reach a real database.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));

vi.mock("@/server/modules/auth/next-auth", () => ({ auth: vi.fn() }));
vi.mock("next/server", async () => {
  const actual =
    await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: vi.fn() };
});
vi.mock("@vercel/functions", () => ({ geolocation: () => ({}) }));
vi.mock("@/server/http/record-user-activity", () => ({
  recordUserActivity: vi.fn(),
}));
vi.mock("@/server/http/rate-limit", () => ({
  checkChatRateLimit: checkChatRateLimitMock,
}));
vi.mock("@/server/modules/billing/turn-slots", async () => {
  const actual = await vi.importActual<
    typeof import("@/server/modules/billing/turn-slots")
  >("@/server/modules/billing/turn-slots");
  return { ...actual, acquireTurnSlot: acquireTurnSlotMock };
});
vi.mock("@/server/modules/billing/turn-balance", () => ({
  checkTurnBalance: checkTurnBalanceMock,
}));
vi.mock("@/lib/ai/generate-chat-title", () => ({
  generateTitleFromUserMessage: vi.fn(),
}));

vi.mock("@/server/modules/chat/queries/get-chat-by-id", () => ({
  getChatById: getChatByIdMock,
}));
vi.mock("@/server/modules/chat/queries/get-last-assistant-model-id", () => ({
  getLastAssistantModelId: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/server/modules/chat/queries/pin-chat-model", () => ({
  pinChatModel: vi.fn().mockResolvedValue({ status: "pinned" }),
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/modules/chat/queries/save-chat", () => ({
  saveChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/server/modules/chat/queries/create-stream-id", () => ({
  createStreamId: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/server/modules/chat/queries/update-chat-title", () => ({
  updateChatTitle: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/delete-chat-by-id", () => ({
  deleteChatById: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/get-project-by-id", () => ({
  getProjectById: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/increment-project-usage", () => ({
  incrementProjectUsage: vi.fn(),
}));

vi.mock("@/app/(chat)/api/chat/_lib/handlers/text-chat", () => ({
  runTextChat: runTextChatMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/handlers/image-generation", () => ({
  runImageGeneration: runImageGenerationMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/handlers/video-generation", () => ({
  runVideoGeneration: runVideoGenerationMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/persist-assistant-turn", () => ({
  persistAssistantTurn: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/(chat)/api/chat/_lib/stream-context", () => ({
  getStreamContext: getStreamContextMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/stop-signal", () => ({
  watchChatStop: () => () => Promise.resolve(),
}));

const mockedAuth = vi.mocked(auth as unknown as () => Promise<Session | null>);

const CHAT_ID = "3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";
const MESSAGE_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const START_TIMEOUT_MS = 5000;

const postTurn = (signal?: AbortSignal): Promise<Response> =>
  chatPost(
    new Request("http://localhost/api/chat", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: CHAT_ID,
        message: {
          id: MESSAGE_ID,
          role: "user",
          parts: [{ type: "text", text: "hello" }],
        },
        selectedChatModel: DEFAULT_CHAT_MODEL,
      }),
    })
  );

const drainResponseStream = async (response: Response): Promise<void> => {
  const reader = response.body?.getReader();
  let isDone = !reader;
  while (reader && !isDone) {
    ({ done: isDone } = await reader.read());
  }
};

type MakeStream = () => ReadableStream<string>;

const neverSettles = (): Promise<ReadableStream<string> | null> =>
  new Promise<ReadableStream<string> | null>(() => {
    // never settles
  });

/** Installs a stream context whose library call is driven by the test. */
const useStreamContext = (
  create: (makeStream: MakeStream) => Promise<ReadableStream<string> | null>
): void => {
  getStreamContextMock.mockReturnValue({
    createNewResumableStream: vi.fn((_id: string, makeStream: MakeStream) =>
      create(makeStream)
    ),
  });
};

/** The functions the route handed to `after()`. */
const afterThunks = (): (() => unknown)[] =>
  vi.mocked(after).mock.calls.map(([task]) => task as () => unknown);

describe("POST /api/chat: a resumable stream that never starts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    mockedAuth.mockResolvedValue({
      user: { id: "user-1" },
      expires: "",
    } as Session);
    checkChatRateLimitMock.mockResolvedValue({ success: true });
    acquireTurnSlotMock.mockResolvedValue({
      release: vi.fn().mockResolvedValue(undefined),
      whenReleased: Promise.resolve(),
    });
    checkTurnBalanceMock.mockResolvedValue({
      isSufficient: true,
      requiredMinor: 100,
      availableMinor: 5000,
    });
    getChatByIdMock.mockResolvedValue(null);
    runTextChatMock.mockImplementation((ctx) => {
      ctx.turnOutcome = "completed";
      ctx.turnSettlement.resolve();
      return Promise.resolve();
    });
    useStreamContext(() => neverSettles());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("streams bare after 5 seconds and runs the handler once", async () => {
    // Arrange
    const pending = postTurn();

    // Act
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    const response = await pending;
    await drainResponseStream(response);

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(runTextChatMock).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-stream] resumable stream unavailable, streaming without resume",
      expect.objectContaining({ chatId: CHAT_ID, reason: "timeout" }),
      undefined
    );
  });

  it("registers exactly the bare path's two after() hooks that a resumable turn does not", async () => {
    // Arrange: a control turn whose library answers in time
    useStreamContext(async (makeStream) => makeStream());
    await drainResponseStream(await postTurn());
    const controlHookCount = afterThunks().length;
    vi.mocked(after).mockClear();
    useStreamContext(() => neverSettles());

    // Act
    const pending = postTurn();
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    await drainResponseStream(await pending);

    // Assert: turnDone and the settlement, both resolved by the finished turn
    const thunks = afterThunks();
    expect(thunks).toHaveLength(controlHookCount + 2);
    const bareHooks = thunks.slice(-2).map((hook) => hook());
    await expect(Promise.all(bareHooks)).resolves.toBeDefined();
  });

  it("skips the handler like the no-Redis path when the client left during the wait", async () => {
    // Arrange
    const clientConnection = new AbortController();
    const pending = postTurn(clientConnection.signal);
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS - 1000);

    // Act
    clientConnection.abort();
    await vi.advanceTimersByTimeAsync(1000);
    const response = await pending;
    await drainResponseStream(response);

    // Assert
    expect(response.status).toBe(200);
    expect(runTextChatMock).not.toHaveBeenCalled();
  });

  it("runs the handler once when the library asks for the stream after the fallback", async () => {
    // Arrange
    let libraryMakeStream: MakeStream | undefined;
    useStreamContext((makeStream) => {
      libraryMakeStream = makeStream;
      return neverSettles();
    });
    const pending = postTurn();
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    const response = await pending;
    await drainResponseStream(response);

    // Act: the library wakes up late
    const lateStream = libraryMakeStream?.();
    if (lateStream) {
      await drainResponseStream(new Response(lateStream));
    }

    // Assert
    expect(lateStream).toBeDefined();
    expect(runTextChatMock).toHaveBeenCalledTimes(1);
  });
});
