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
import { auth } from "@/server/modules/auth/next-auth";

type StoredChat = { id: string; userId: string; modelId: string | null };

type ChatModelFacts = {
  hasMessages: boolean;
  lastAssistantModelId: string | null;
};

type PinResult =
  | { isPinned: true }
  | { isPinned: false; currentModelId: string | null };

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
  getChatModelFactsMock,
  pinChatModelMock,
  saveChatMock,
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
  getChatByIdMock:
    vi.fn<(input: { id: string }) => Promise<StoredChat | null>>(),
  getChatModelFactsMock:
    vi.fn<(input: { chatId: string }) => Promise<ChatModelFacts>>(),
  pinChatModelMock: vi.fn<(input: PinRequest) => Promise<PinResult>>(),
  saveChatMock: vi.fn<(input: Record<string, unknown>) => Promise<void>>(),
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
vi.mock("@/server/modules/chat/queries/get-chat-model-facts", () => ({
  getChatModelFacts: getChatModelFactsMock,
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
const IMAGE_MODEL_ID = "flux-2-max";
const HIDDEN_MODEL_ID = "sonar-pro";

const REQUEST_THINKING = { type: "effort", value: "high" } as const;
const REQUEST_IMAGE_SETTING = { quality: "high", aspectRatio: "16:9" };
const REQUEST_VIDEO_SETTING = { duration: "8", aspectRatio: "16:9" };

const storedChat = (modelId: string | null, userId = USER_ID): StoredChat => ({
  id: CHAT_ID,
  userId,
  modelId,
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
  await drainResponseStream(response);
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
    getChatModelFactsMock.mockResolvedValue({
      hasMessages: true,
      lastAssistantModelId: null,
    });
    pinChatModelMock.mockResolvedValue({ isPinned: true });
    saveChatMock.mockResolvedValue(undefined);
    runTextChatMock.mockImplementation(settleTurn);
    runImageGenerationMock.mockImplementation(settleTurn);
    runVideoGenerationMock.mockImplementation(settleTurn);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs the image handler for a chat bound to an image model when a text model is requested", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(IMAGE_MODEL_ID));

    // Act
    const response = await postTurn(TEXT_MODEL_ID);

    // Assert
    expect(response.status).toBe(200);
    expect(handlerRunCounts()).toEqual({ text: 0, image: 1, video: 0 });
    expect(runImageGenerationMock.mock.calls[0][0].model).toBe(IMAGE_MODEL_ID);
    expect(acquireTurnSlotMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "media" })
    );
    expect(checkTurnBalanceMock).toHaveBeenCalledWith({
      userId: USER_ID,
      mode: "image",
      estimatedCostUsd: getMediaCostEstimateUsd(IMAGE_MODEL_ID),
    });
    expect(pinChatModelMock).not.toHaveBeenCalled();
  });

  it("drops the request's settings and logs the override without the message text", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(IMAGE_MODEL_ID));

    // Act
    await postTurn(TEXT_MODEL_ID, {
      thinkingSetting: REQUEST_THINKING,
      imageGenSetting: REQUEST_IMAGE_SETTING,
      videoGenSetting: REQUEST_VIDEO_SETTING,
    });

    // Assert
    expect(validateThinkingSetting).toHaveBeenCalledWith(
      IMAGE_MODEL_ID,
      undefined
    );
    expect(validateImageGenSetting).toHaveBeenCalledWith(
      IMAGE_MODEL_ID,
      undefined
    );
    expect(validateVideoGenSetting).toHaveBeenCalledWith(
      IMAGE_MODEL_ID,
      undefined
    );
    expect(console.warn).toHaveBeenCalledWith("[chat-model-override]", {
      userId: USER_ID,
      chatId: CHAT_ID,
      requestedModelId: TEXT_MODEL_ID,
      chatModelId: IMAGE_MODEL_ID,
    });
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      SECRET_MESSAGE_TEXT
    );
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

  it("runs the text handler for a chat bound to a text model when an image model is requested", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(TEXT_MODEL_ID));

    // Act
    await postTurn(IMAGE_MODEL_ID);

    // Assert
    expect(handlerRunCounts()).toEqual({ text: 1, image: 0, video: 0 });
    expect(runTextChatMock.mock.calls[0][0].model).toBe(TEXT_MODEL_ID);
    expect(acquireTurnSlotMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "text" })
    );
    expect(checkTurnBalanceMock).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "text" })
    );
  });

  it("derives the model of a legacy chat from its last answer and pins it", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(null));
    getChatModelFactsMock.mockResolvedValue({
      hasMessages: true,
      lastAssistantModelId: OTHER_TEXT_MODEL_ID,
    });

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
    getChatModelFactsMock.mockResolvedValue({
      hasMessages: true,
      lastAssistantModelId: OTHER_TEXT_MODEL_ID,
    });

    // Act
    await postTurn(TEXT_MODEL_ID);

    // Assert
    expect(runTextChatMock.mock.calls[0][0].model).toBe(TEXT_MODEL_ID);
    expect(pinChatModelMock).toHaveBeenCalledWith({
      chatId: CHAT_ID,
      modelId: TEXT_MODEL_ID,
      expectedModelId: HIDDEN_MODEL_ID,
    });
  });

  it("pins the request's model again for a bound chat without messages", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(TEXT_MODEL_ID));
    getChatModelFactsMock.mockResolvedValue({
      hasMessages: false,
      lastAssistantModelId: null,
    });

    // Act
    await postTurn(IMAGE_MODEL_ID);

    // Assert
    expect(handlerRunCounts()).toEqual({ text: 0, image: 1, video: 0 });
    expect(pinChatModelMock).toHaveBeenCalledWith({
      chatId: CHAT_ID,
      modelId: IMAGE_MODEL_ID,
      expectedModelId: TEXT_MODEL_ID,
    });
  });

  it("answers 403 for another user's chat after the slot, without reading its messages", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(TEXT_MODEL_ID, OTHER_USER_ID));

    // Act
    const response = await postTurn(IMAGE_MODEL_ID);

    // Assert
    expect(response.status).toBe(403);
    expect(acquireTurnSlotMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "media" })
    );
    expect(getChatModelFactsMock).not.toHaveBeenCalled();
    expect(pinChatModelMock).not.toHaveBeenCalled();
    expect(saveChatMock).not.toHaveBeenCalled();
    expect(releaseTurnSlotMock).toHaveBeenCalledTimes(1);
    expect(handlerRunCounts()).toEqual({ text: 0, image: 0, video: 0 });
  });

  it("pins nothing when no turn slot is free", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(null));
    acquireTurnSlotMock.mockResolvedValue(null);

    // Act
    const response = await postTurn(TEXT_MODEL_ID);

    // Assert
    expect(response.status).toBe(429);
    expect(pinChatModelMock).not.toHaveBeenCalled();
  });

  it("uses the winner's model when another turn pinned the chat first in the same mode", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(null));
    getChatModelFactsMock.mockResolvedValue({
      hasMessages: true,
      lastAssistantModelId: OTHER_TEXT_MODEL_ID,
    });
    pinChatModelMock.mockResolvedValue({
      isPinned: false,
      currentModelId: TEXT_MODEL_ID,
    });

    // Act
    await postTurn(TEXT_MODEL_ID);

    // Assert
    expect(runTextChatMock.mock.calls[0][0].model).toBe(TEXT_MODEL_ID);
  });

  it("keeps its own model when the winner's model is in another mode", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(null));
    getChatModelFactsMock.mockResolvedValue({
      hasMessages: true,
      lastAssistantModelId: OTHER_TEXT_MODEL_ID,
    });
    pinChatModelMock.mockResolvedValue({
      isPinned: false,
      currentModelId: IMAGE_MODEL_ID,
    });

    // Act
    await postTurn(TEXT_MODEL_ID);

    // Assert
    expect(handlerRunCounts()).toEqual({ text: 1, image: 0, video: 0 });
    expect(runTextChatMock.mock.calls[0][0].model).toBe(OTHER_TEXT_MODEL_ID);
  });

  it("reads no messages and pins nothing when the pinned model equals the request's", async () => {
    // Arrange
    getChatByIdMock.mockResolvedValue(storedChat(TEXT_MODEL_ID));

    // Act
    await postTurn(TEXT_MODEL_ID);

    // Assert
    expect(getChatModelFactsMock).not.toHaveBeenCalled();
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
    expect(getChatModelFactsMock).not.toHaveBeenCalled();
    expect(handlerRunCounts()).toEqual({ text: 0, image: 1, video: 0 });
  });
});
