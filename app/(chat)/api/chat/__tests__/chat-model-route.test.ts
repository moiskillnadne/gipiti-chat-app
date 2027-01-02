import type { Session } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as chatPost } from "@/app/(chat)/api/chat/route";
import {
  DEFAULT_CHAT_MODEL,
  getMediaCostEstimateUsd,
  validateImageGenSetting,
  validateThinkingSetting,
  validateVideoGenSetting,
} from "@/lib/ai/models";
import { ChatSDKError } from "@/lib/errors";
import type { Chat } from "@/server/db/schema";
import { auth } from "@/server/modules/auth/next-auth";

type PinResult =
  | { status: "pinned" }
  | { status: "lost"; currentModelId: string | null }
  | { status: "missing" };

type PinRequest = {
  chatId: string;
  modelId: string;
  expectedModelId: string | null;
};

type TurnSlotRequest = { userId: string; kind: string; ttlMs: number };

type HeldTurnSlot = {
  release: () => Promise<void>;
  whenReleased: Promise<void>;
};

type TurnBalanceRequest = {
  userId: string;
  mode: string;
  estimatedCostUsd?: number;
};

/** The part of the turn context these tests look at. */
type ObservedTurnContext = {
  model: string;
  thinkingSetting?: unknown;
  imageGenSetting?: unknown;
  videoGenSetting?: unknown;
  turnOutcome?: string;
  turnSettlement: { resolve: () => void };
};

type ModeHandler = (ctx: ObservedTurnContext, writer: unknown) => Promise<void>;

const {
  checkChatRateLimitMock,
  acquireTurnSlotMock,
  releaseTurnSlotMock,
  checkTurnBalanceMock,
  getChatByIdMock,
  getLastAssistantModelIdMock,
  pinChatModelMock,
  saveChatMock,
  saveMessagesMock,
  runTextChatMock,
  runImageGenerationMock,
  runVideoGenerationMock,
} = vi.hoisted(() => ({
  checkChatRateLimitMock:
    vi.fn<(userId: string) => Promise<{ success: boolean }>>(),
  acquireTurnSlotMock:
    vi.fn<(input: TurnSlotRequest) => Promise<HeldTurnSlot | null>>(),
  releaseTurnSlotMock: vi.fn<() => Promise<void>>(),
  checkTurnBalanceMock:
    vi.fn<(input: TurnBalanceRequest) => Promise<unknown>>(),
  getChatByIdMock: vi.fn<(input: { id: string }) => Promise<Chat | null>>(),
  getLastAssistantModelIdMock:
    vi.fn<(input: { chatId: string }) => Promise<string | null>>(),
  pinChatModelMock: vi.fn<(input: PinRequest) => Promise<PinResult>>(),
  saveChatMock: vi.fn<(input: Record<string, unknown>) => Promise<void>>(),
  saveMessagesMock: vi.fn<(input: unknown) => Promise<void>>(),
  runTextChatMock: vi.fn<ModeHandler>(),
  runImageGenerationMock: vi.fn<ModeHandler>(),
  runVideoGenerationMock: vi.fn<ModeHandler>(),
}));

// Safety net: nothing below may reach a real database.
vi.mock("@/server/http/read-claude-thought-titles-flag", () => ({
  readClaudeThoughtTitlesFlag: async () => false,
}));
vi.mock("@/server/http/read-chat-search-flag", () => ({
  readChatSearchAccess: vi.fn(),
}));
vi.mock("@/server/http/read-chat-questions-flag", () => ({
  readChatQuestionsFlag: async () => false,
}));
vi.mock("@/server/http/read-enabled-integrations", () => ({
  readEnabledIntegrations: async () => new Set(),
}));
vi.mock("@/app/(chat)/api/chat/_lib/load-turn-memory", () => ({
  loadTurnMemory: vi.fn(async () => null),
}));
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
// Real validators, wrapped so a test can see what each was given.
vi.mock("@/lib/ai/models", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/ai/models")>("@/lib/ai/models");
  return {
    ...actual,
    validateThinkingSetting: vi.fn(actual.validateThinkingSetting),
    validateImageGenSetting: vi.fn(actual.validateImageGenSetting),
    validateVideoGenSetting: vi.fn(actual.validateVideoGenSetting),
  };
});

vi.mock("@/server/modules/chat/queries/get-chat-by-id", () => ({
  getChatById: getChatByIdMock,
}));
vi.mock("@/server/modules/chat/queries/get-last-assistant-model-id", () => ({
  getLastAssistantModelId: getLastAssistantModelIdMock,
}));
vi.mock("@/server/modules/chat/queries/pin-chat-model", () => ({
  pinChatModel: pinChatModelMock,
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/server/modules/chat/queries/save-chat", () => ({
  saveChat: saveChatMock,
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: saveMessagesMock,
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
  getStreamContext: () => null,
}));
vi.mock("@/app/(chat)/api/chat/_lib/stop-signal", () => ({
  watchChatStop: () => () => Promise.resolve(),
}));

// `auth` is overloaded (route wrapper and session getter); tests use the getter.
const mockedAuth = vi.mocked(auth as unknown as () => Promise<Session | null>);

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";
const CHAT_ID = "3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";
const MESSAGE_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const SECRET_MESSAGE_TEXT = "a-private-question-about-taxes";

const TEXT_MODEL_ID = DEFAULT_CHAT_MODEL;
const OTHER_TEXT_MODEL_ID = "gpt-6-sol";
const THIRD_TEXT_MODEL_ID = "gpt-6-astra";
const IMAGE_MODEL_ID = "flux-2-max";
const OTHER_IMAGE_MODEL_ID = "flux-3-image-klein";
const HIDDEN_MODEL_ID = "sonar-pro";

const REQUEST_THINKING = { type: "effort", value: "high" } as const;
const REQUEST_IMAGE_SETTING = { quality: "high", aspectRatio: "16:9" };
const REQUEST_VIDEO_SETTING = { duration: "8", aspectRatio: "16:9" };

const storedChat = (modelId: string | null, userId = USER_ID): Chat => ({
  id: CHAT_ID,
  createdAt: new Date("2026-01-01T10:00:00Z"),
  title: "Chat",
  userId,
  lastContext: null,
  modelId,
  projectId: null,
  lastMessageAt: null,
  projectLeftAt: null,
});

const buildBody = (
  requestedModelId: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> => ({
  id: CHAT_ID,
  message: {
    id: MESSAGE_ID,
    role: "user",
    parts: [{ type: "text", text: SECRET_MESSAGE_TEXT }],
  },
  selectedChatModel: requestedModelId,
  ...overrides,
});

const drainResponseStream = async (response: Response): Promise<void> => {
  const reader = response.body?.getReader();
  if (!reader) {
    return;
  }
  let isDone = false;
  while (!isDone) {
    ({ done: isDone } = await reader.read());
  }
};

/** Sends one turn and reads its stream to the end. */
const postTurn = async (
  requestedModelId: string,
  overrides: Record<string, unknown> = {}
): Promise<Response> => {
  const response = await chatPost(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildBody(requestedModelId, overrides)),
    })
  );
  // A refusal's JSON body stays unread for the test to look at.
  if (response.ok) {
    await drainResponseStream(response);
  }
  return response;
};

const settleTurn: ModeHandler = (ctx) => {
  ctx.turnOutcome = "completed";
  ctx.turnSettlement.resolve();
  return Promise.resolve();
};

const handlerRunCounts = () => ({
  text: runTextChatMock.mock.calls.length,
  image: runImageGenerationMock.mock.calls.length,
  video: runVideoGenerationMock.mock.calls.length,
});

const readErrorCode = async (response: Response): Promise<string> =>
  ((await response.json()) as { code: string }).code;

const arrangeLegacyChatWithAnswer = (lastAssistantModelId: string): void => {
  getChatByIdMock.mockResolvedValue(storedChat(null));
  getLastAssistantModelIdMock.mockResolvedValue(lastAssistantModelId);
};

/** How many times each thing a started turn does was called. */
const startedTurnCounts = () => ({
  slots: acquireTurnSlotMock.mock.calls.length,
  chatSaves: saveChatMock.mock.calls.length,
  messageSaves: saveMessagesMock.mock.calls.length,
  pins: pinChatModelMock.mock.calls.length,
  handlers: handlerRunCounts(),
});

const NO_TURN_STARTED = {
  slots: 0,
  chatSaves: 0,
  messageSaves: 0,
  pins: 0,
  handlers: { text: 0, image: 0, video: 0 },
};

describe("POST /api/chat: one chat, one model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({
      user: { id: USER_ID },
      expires: "",
    } as Session);
    checkChatRateLimitMock.mockResolvedValue({ success: true });
    releaseTurnSlotMock.mockResolvedValue(undefined);
    acquireTurnSlotMock.mockResolvedValue({
      release: releaseTurnSlotMock,
      whenReleased: Promise.resolve(),
    });
    checkTurnBalanceMock.mockResolvedValue({
      isSufficient: true,
      requiredMinor: 100,
      availableMinor: 5000,
    });
    getChatByIdMock.mockResolvedValue(null);
    getLastAssistantModelIdMock.mockResolvedValue(null);
    pinChatModelMock.mockResolvedValue({ status: "pinned" });
    saveChatMock.mockResolvedValue(undefined);
    saveMessagesMock.mockResolvedValue(undefined);
    runTextChatMock.mockImplementation(settleTurn);
    runImageGenerationMock.mockImplementation(settleTurn);
    runVideoGenerationMock.mockImplementation(settleTurn);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("a request of another mode than the chat's", () => {
    it.each([
      ["a text request against an image chat", IMAGE_MODEL_ID, TEXT_MODEL_ID],
      ["an image request against a text chat", TEXT_MODEL_ID, IMAGE_MODEL_ID],
    ])(
      "answers 409 conflict:chat before the slot for %s",
      async (_label, chatModelId, requestedModelId) => {
        // Arrange
        getChatByIdMock.mockResolvedValue(storedChat(chatModelId));

        // Act
        const response = await postTurn(requestedModelId);

        // Assert
        expect(response.status).toBe(409);
        expect(await readErrorCode(response)).toBe("conflict:chat");
        expect(startedTurnCounts()).toEqual(NO_TURN_STARTED);
        expect(console.warn).toHaveBeenCalledWith("[chat-model-refused]", {
          userId: USER_ID,
          chatId: CHAT_ID,
          requestedModelId,
          chatModelId,
        });
      }
    );

    it("refuses a legacy chat by the mode of its derived model", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(IMAGE_MODEL_ID);

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(409);
      expect(startedTurnCounts()).toEqual(NO_TURN_STARTED);
    });
  });

  describe("a request of the same mode as the chat's", () => {
    it("runs the chat's model, drops the request's settings and logs the override", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(OTHER_TEXT_MODEL_ID));

      // Act
      const response = await postTurn(TEXT_MODEL_ID, {
        thinkingSetting: REQUEST_THINKING,
        imageGenSetting: REQUEST_IMAGE_SETTING,
        videoGenSetting: REQUEST_VIDEO_SETTING,
      });

      // Assert
      expect(response.status).toBe(200);
      expect(runTextChatMock.mock.calls[0][0].model).toBe(OTHER_TEXT_MODEL_ID);
      expect(validateThinkingSetting).toHaveBeenCalledWith(
        OTHER_TEXT_MODEL_ID,
        undefined
      );
      expect(validateImageGenSetting).toHaveBeenCalledWith(
        OTHER_TEXT_MODEL_ID,
        undefined
      );
      expect(validateVideoGenSetting).toHaveBeenCalledWith(
        OTHER_TEXT_MODEL_ID,
        undefined
      );
      expect(console.warn).toHaveBeenCalledWith("[chat-model-override]", {
        userId: USER_ID,
        chatId: CHAT_ID,
        requestedModelId: TEXT_MODEL_ID,
        chatModelId: OTHER_TEXT_MODEL_ID,
      });
      expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
        SECRET_MESSAGE_TEXT
      );
    });

    it("runs an image chat's own model for a request of another image model", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(IMAGE_MODEL_ID));

      // Act
      await postTurn(OTHER_IMAGE_MODEL_ID);

      // Assert
      expect(handlerRunCounts()).toEqual({ text: 0, image: 1, video: 0 });
      expect(runImageGenerationMock.mock.calls[0][0].model).toBe(
        IMAGE_MODEL_ID
      );
      expect(acquireTurnSlotMock).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "media" })
      );
      expect(checkTurnBalanceMock).toHaveBeenCalledWith({
        userId: USER_ID,
        mode: "image",
        estimatedCostUsd: getMediaCostEstimateUsd(IMAGE_MODEL_ID),
      });
    });

    it("keeps the request's settings when the request names the chat's own model", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(TEXT_MODEL_ID));

      // Act
      await postTurn(TEXT_MODEL_ID, { thinkingSetting: REQUEST_THINKING });

      // Assert
      expect(validateThinkingSetting).toHaveBeenCalledWith(
        TEXT_MODEL_ID,
        REQUEST_THINKING
      );
      expect(console.warn).not.toHaveBeenCalled();
    });
  });

  describe("cost estimate of a video turn", () => {
    it("gates the balance on the turn's own video setting", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat("kling-4.5"));

      // Act
      await postTurn("kling-4.5", {
        videoGenSetting: { resolution: "1080p", duration: "10" },
      });

      // Assert
      expect(checkTurnBalanceMock).toHaveBeenCalledWith({
        userId: USER_ID,
        mode: "video",
        estimatedCostUsd: getMediaCostEstimateUsd("kling-4.5", {
          resolution: "1080p",
          duration: "10",
        }),
      });
    });
  });

  describe("binding a chat", () => {
    it("derives the model of a legacy chat from its last answer and pins it", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(OTHER_TEXT_MODEL_ID);

      // Act
      await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(runTextChatMock.mock.calls[0][0].model).toBe(OTHER_TEXT_MODEL_ID);
      expect(pinChatModelMock).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        modelId: OTHER_TEXT_MODEL_ID,
        expectedModelId: null,
      });
    });

    it("runs a chat pinned to a hidden model on the request's model and rebinds it", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(HIDDEN_MODEL_ID));

      // Act
      await postTurn(IMAGE_MODEL_ID);

      // Assert
      expect(handlerRunCounts()).toEqual({ text: 0, image: 1, video: 0 });
      expect(getLastAssistantModelIdMock).not.toHaveBeenCalled();
      expect(pinChatModelMock).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        modelId: IMAGE_MODEL_ID,
        expectedModelId: HIDDEN_MODEL_ID,
      });
    });

    it("still uses the model of a pinned chat that has no messages", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(OTHER_TEXT_MODEL_ID));

      // Act
      await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(runTextChatMock.mock.calls[0][0].model).toBe(OTHER_TEXT_MODEL_ID);
      expect(getLastAssistantModelIdMock).not.toHaveBeenCalled();
      expect(pinChatModelMock).not.toHaveBeenCalled();
    });

    it("reads no messages and pins nothing when the pinned model equals the request's", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(TEXT_MODEL_ID));

      // Act
      await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(getLastAssistantModelIdMock).not.toHaveBeenCalled();
      expect(pinChatModelMock).not.toHaveBeenCalled();
      expect(runTextChatMock.mock.calls[0][0].model).toBe(TEXT_MODEL_ID);
    });

    it("writes the request's model when it creates the chat", async () => {
      // Act
      await postTurn(IMAGE_MODEL_ID);

      // Assert
      expect(saveChatMock).toHaveBeenCalledWith(
        expect.objectContaining({ id: CHAT_ID, modelId: IMAGE_MODEL_ID })
      );
      expect(getLastAssistantModelIdMock).not.toHaveBeenCalled();
      expect(handlerRunCounts()).toEqual({ text: 0, image: 1, video: 0 });
    });

    it("pins nothing when no turn slot is free", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(OTHER_TEXT_MODEL_ID);
      acquireTurnSlotMock.mockResolvedValue(null);

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(429);
      expect(pinChatModelMock).not.toHaveBeenCalled();
    });
  });

  describe("another user's chat", () => {
    it("answers 403 after the slot, without reading its messages or pinning it", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(
        storedChat(TEXT_MODEL_ID, OTHER_USER_ID)
      );

      // Act
      const response = await postTurn(IMAGE_MODEL_ID);

      // Assert
      expect(response.status).toBe(403);
      expect(acquireTurnSlotMock).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "media" })
      );
      expect(getLastAssistantModelIdMock).not.toHaveBeenCalled();
      expect(pinChatModelMock).not.toHaveBeenCalled();
      expect(saveChatMock).not.toHaveBeenCalled();
      expect(releaseTurnSlotMock).toHaveBeenCalledTimes(1);
      expect(handlerRunCounts()).toEqual({ text: 0, image: 0, video: 0 });
    });
  });

  describe("a pin that lost a race", () => {
    it("runs the winner's model when it differs from the request's but has the same mode", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(OTHER_TEXT_MODEL_ID);
      pinChatModelMock.mockResolvedValue({
        status: "lost",
        currentModelId: THIRD_TEXT_MODEL_ID,
      });

      // Act
      await postTurn(TEXT_MODEL_ID, { thinkingSetting: REQUEST_THINKING });

      // Assert
      expect(runTextChatMock.mock.calls[0][0].model).toBe(THIRD_TEXT_MODEL_ID);
      expect(validateThinkingSetting).toHaveBeenCalledWith(
        THIRD_TEXT_MODEL_ID,
        undefined
      );
      expect(checkTurnBalanceMock).toHaveBeenCalledWith({
        userId: USER_ID,
        mode: "text",
        estimatedCostUsd: getMediaCostEstimateUsd(THIRD_TEXT_MODEL_ID),
      });
      expect(console.warn).toHaveBeenCalledWith("[chat-model-pin-lost]", {
        userId: USER_ID,
        chatId: CHAT_ID,
        ownModelId: OTHER_TEXT_MODEL_ID,
        currentModelId: THIRD_TEXT_MODEL_ID,
        adoptedModelId: THIRD_TEXT_MODEL_ID,
      });
      expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
        SECRET_MESSAGE_TEXT
      );
    });

    it("answers 409 conflict:chat and frees the slot once when the winner's model has another mode", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(OTHER_TEXT_MODEL_ID);
      pinChatModelMock.mockResolvedValue({
        status: "lost",
        currentModelId: IMAGE_MODEL_ID,
      });

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(409);
      expect(await readErrorCode(response)).toBe("conflict:chat");
      expect(releaseTurnSlotMock).toHaveBeenCalledTimes(1);
      expect(saveMessagesMock).not.toHaveBeenCalled();
      expect(handlerRunCounts()).toEqual({ text: 0, image: 0, video: 0 });
    });
  });

  describe("a pin that finds the chat deleted", () => {
    it("answers 404 not_found:chat and frees the slot once, starting nothing", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(OTHER_TEXT_MODEL_ID);
      pinChatModelMock.mockResolvedValue({ status: "missing" });

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(404);
      expect(await readErrorCode(response)).toBe("not_found:chat");
      expect(releaseTurnSlotMock).toHaveBeenCalledTimes(1);
      expect(saveChatMock).not.toHaveBeenCalled();
      expect(saveMessagesMock).not.toHaveBeenCalled();
      expect(handlerRunCounts()).toEqual({ text: 0, image: 0, video: 0 });
    });
  });

  describe("current behaviour that is documented, not endorsed", () => {
    it("resolves a hidden requested model to the default text model before the mode check, so an image chat answers 409", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(IMAGE_MODEL_ID));

      // Act
      const response = await postTurn(HIDDEN_MODEL_ID);

      // Assert
      expect(response.status).toBe(409);
      expect(console.warn).toHaveBeenCalledWith("[chat-model-refused]", {
        userId: USER_ID,
        chatId: CHAT_ID,
        requestedModelId: DEFAULT_CHAT_MODEL,
        chatModelId: IMAGE_MODEL_ID,
      });
    });

    it("leaves an unbound legacy chat pinned when the turn is then refused for balance", async () => {
      // Arrange
      getChatByIdMock.mockResolvedValue(storedChat(HIDDEN_MODEL_ID));
      checkTurnBalanceMock.mockResolvedValue({
        isSufficient: false,
        requiredMinor: 100,
        availableMinor: 0,
      });

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(429);
      expect(await readErrorCode(response)).toBe("quota_exceeded:chat");
      expect(pinChatModelMock).toHaveBeenCalledWith({
        chatId: CHAT_ID,
        modelId: TEXT_MODEL_ID,
        expectedModelId: HIDDEN_MODEL_ID,
      });
      expect(releaseTurnSlotMock).toHaveBeenCalledTimes(1);
      expect(handlerRunCounts()).toEqual({ text: 0, image: 0, video: 0 });
    });
  });

  describe("database failures", () => {
    it.each([
      ["reading the chat", () => getChatByIdMock],
      ["reading the last answer", () => getLastAssistantModelIdMock],
    ])(
      "answers 500 before the slot when %s fails",
      async (_label, pickFailingMock) => {
        // Arrange
        getChatByIdMock.mockResolvedValue(storedChat(null));
        pickFailingMock().mockRejectedValue(
          new ChatSDKError("bad_request:database")
        );

        // Act
        const response = await postTurn(TEXT_MODEL_ID);

        // Assert
        expect(response.status).toBe(500);
        expect(acquireTurnSlotMock).not.toHaveBeenCalled();
        expect(saveMessagesMock).not.toHaveBeenCalled();
      }
    );

    it("answers 500 and frees the slot once when the pin fails", async () => {
      // Arrange
      arrangeLegacyChatWithAnswer(OTHER_TEXT_MODEL_ID);
      pinChatModelMock.mockRejectedValue(
        new ChatSDKError("bad_request:database")
      );

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(500);
      expect(releaseTurnSlotMock).toHaveBeenCalledTimes(1);
      expect(saveMessagesMock).not.toHaveBeenCalled();
      expect(handlerRunCounts()).toEqual({ text: 0, image: 0, video: 0 });
    });
  });

  describe("refusals before the model is decided", () => {
    it("does not read the chat for an anonymous request", async () => {
      // Arrange
      mockedAuth.mockResolvedValue(null);

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(401);
      expect(getChatByIdMock).not.toHaveBeenCalled();
    });

    it("does not read the chat for a rate-limited request", async () => {
      // Arrange
      checkChatRateLimitMock.mockResolvedValue({ success: false });

      // Act
      const response = await postTurn(TEXT_MODEL_ID);

      // Assert
      expect(response.status).toBe(429);
      expect(getChatByIdMock).not.toHaveBeenCalled();
    });
  });
});
