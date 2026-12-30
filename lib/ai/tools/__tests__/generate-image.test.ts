import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { customProvider } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";

const {
  uploadGeneratedImageMock,
  saveDocumentMock,
  isFreeUserByIdMock,
  canGetEmailBonusMock,
} = vi.hoisted(() => ({
  canGetEmailBonusMock: vi.fn(),
  uploadGeneratedImageMock: vi.fn(),
  saveDocumentMock: vi.fn(),
  isFreeUserByIdMock: vi.fn(),
}));

vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: canGetEmailBonusMock,
}));
vi.mock("@/lib/ai/media-upload", () => ({
  uploadGeneratedImage: uploadGeneratedImageMock,
}));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: saveDocumentMock,
}));
vi.mock("@/server/modules/subscription/is-free-user", () => ({
  isFreeUserById: isFreeUserByIdMock,
}));

import {
  createImageUsageAccumulator,
  generateImageTool,
  type ImageReservation,
} from "../generate-image";

// The tool passes a model id string to `streamText`, so the model is found
// through the SDK's default provider. The stream runs through the REAL
// `streamText`.

const ANY_URL_PATTERN = /.*/;
const IMAGE_MODEL_ID = "google/gemini-nano-banana-3";
const FILE_BASE64 = "aGVsbG8gaW1hZ2U=";
const FILE_BYTES = new Uint8Array(Buffer.from(FILE_BASE64, "base64"));
const REASONING_BASE64 = "cmVhc29uaW5nIGltYWdl";
const GATEWAY_COST_USD = "0.04";
const REASONING_WARNING = "[generate-image] using the file from reasoning";

const finishPart: LanguageModelV4StreamPart = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  providerMetadata: { gateway: { cost: GATEWAY_COST_USD } },
};

const useModelStreaming = (
  parts: LanguageModelV4StreamPart[]
): MockLanguageModelV4 => {
  const model = new MockLanguageModelV4({
    // Like the gateway: a URL is passed on, never downloaded.
    supportedUrls: { "*/*": [ANY_URL_PATTERN] },
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          for (const part of parts) {
            controller.enqueue(part);
          }
          controller.enqueue(finishPart);
          controller.close();
        },
      }),
    }),
  });
  globalThis.AI_SDK_DEFAULT_PROVIDER = customProvider({
    languageModels: { [IMAGE_MODEL_ID]: model },
  });
  return model;
};

type ToolExecute = (
  input: { prompt: string; modelId: string; editPreviousImage?: boolean },
  options: { toolCallId: string; messages: [] }
) => Promise<{
  id: string;
  imageUrl: string | undefined;
  content: string;
  refusalReason?: "limit" | "balance";
  isEmailBonusOffered?: boolean;
}>;

const runTool = (editOptions?: {
  latestImageUrl: string;
  editPreviousImage: boolean;
}) => {
  const accumulator = {
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCost: 0,
    generationCount: 0,
  };
  const imageTool = generateImageTool({
    userId: "user-1",
    chatId: "chat-1",
    usageAccumulator: accumulator,
    latestImageUrl: editOptions?.latestImageUrl,
  });
  const result = (imageTool.execute as unknown as ToolExecute)(
    {
      prompt: "a red fox",
      modelId: IMAGE_MODEL_ID,
      editPreviousImage: editOptions?.editPreviousImage,
    },
    { toolCallId: "call-1", messages: [] }
  );
  return { result, accumulator };
};

describe("generateImage tool with the real streamText", () => {
  const originalProvider = globalThis.AI_SDK_DEFAULT_PROVIDER;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    uploadGeneratedImageMock.mockReset();
    uploadGeneratedImageMock.mockResolvedValue("https://blob.example/img.png");
    saveDocumentMock.mockReset();
    isFreeUserByIdMock.mockReset();
    isFreeUserByIdMock.mockResolvedValue(false);
  });

  afterEach(() => {
    globalThis.AI_SDK_DEFAULT_PROVIDER = originalProvider;
  });

  it("uploads a reasoning file once, when it is the only file, and warns", async () => {
    // Arrange
    useModelStreaming([
      {
        type: "reasoning-file",
        mediaType: "image/jpeg",
        data: { type: "data", data: REASONING_BASE64 },
      },
    ]);
    const warn = vi.spyOn(console, "warn");

    // Act
    const { result, accumulator } = runTool();
    const output = await result;

    // Assert
    expect(uploadGeneratedImageMock).toHaveBeenCalledTimes(1);
    expect(uploadGeneratedImageMock.mock.calls[0]?.slice(0, 2)).toEqual([
      REASONING_BASE64,
      "image/jpeg",
    ]);
    expect(output.imageUrl).toBe("https://blob.example/img.png");
    expect(warn).toHaveBeenCalledWith(
      REASONING_WARNING,
      expect.objectContaining({ modelId: IMAGE_MODEL_ID })
    );
    expect(accumulator.totalCost).toBeCloseTo(0.04, 12);
  });

  it("uploads only the file part when a reasoning file came first", async () => {
    // Arrange
    useModelStreaming([
      {
        type: "reasoning-file",
        mediaType: "image/jpeg",
        data: { type: "data", data: REASONING_BASE64 },
      },
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: FILE_BASE64 },
      },
    ]);
    const warn = vi.spyOn(console, "warn");

    // Act
    await runTool().result;

    // Assert
    expect(uploadGeneratedImageMock).toHaveBeenCalledTimes(1);
    expect(uploadGeneratedImageMock.mock.calls[0]?.slice(0, 2)).toEqual([
      FILE_BASE64,
      "image/png",
    ]);
    expect(warn).not.toHaveBeenCalledWith(REASONING_WARNING, expect.anything());
  });

  it("uploads a file the model sent as bytes", async () => {
    // Arrange
    useModelStreaming([
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: FILE_BYTES },
      },
    ]);

    // Act
    const output = await runTool().result;

    // Assert
    expect(uploadGeneratedImageMock).toHaveBeenCalledTimes(1);
    expect(uploadGeneratedImageMock.mock.calls[0]?.slice(0, 2)).toEqual([
      FILE_BASE64,
      "image/png",
    ]);
    expect(output.imageUrl).toBe("https://blob.example/img.png");
  });

  it("sends the current image as a file part, with no deprecation warning", async () => {
    // Arrange
    const sourceUrl = "https://store.public.blob.vercel-storage.com/source.png";
    const model = useModelStreaming([
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: FILE_BASE64 },
      },
    ]);
    const logWarnings = vi.fn();
    const originalLogger = globalThis.AI_SDK_LOG_WARNINGS;
    globalThis.AI_SDK_LOG_WARNINGS = logWarnings;

    try {
      // Act
      await runTool({ latestImageUrl: sourceUrl, editPreviousImage: true })
        .result;
    } finally {
      globalThis.AI_SDK_LOG_WARNINGS = originalLogger;
    }

    // Assert
    const userMessages = model.doStreamCalls[0].prompt.filter(
      (message) => message.role === "user"
    );
    expect(userMessages).toHaveLength(1);
    expect(userMessages[0]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "a red fox" },
        {
          type: "file",
          mediaType: "image",
          data: { type: "url", url: new URL(sourceUrl) },
        },
      ],
    });
    expect(JSON.stringify(logWarnings.mock.calls)).not.toContain(
      '"image" content part'
    );
  });
});

describe("generate image with a gate", () => {
  beforeEach(() => {
    canGetEmailBonusMock.mockReset();
    canGetEmailBonusMock.mockResolvedValue(false);
  });

  const executeGated = (reserveImage: () => Promise<ImageReservation>) => {
    const usageAccumulator = createImageUsageAccumulator();
    const imageTool = generateImageTool({
      userId: "user-1",
      chatId: "chat-1",
      usageAccumulator,
      gate: { reserveImage },
    });
    const execute = imageTool.execute as unknown as ToolExecute;
    const result = execute(
      { prompt: "a cat", modelId: "model" },
      { toolCallId: "call-1", messages: [] }
    );
    return { result, usageAccumulator };
  };

  it("offers the email bonus in a refusal for balance", async () => {
    // Arrange
    canGetEmailBonusMock.mockResolvedValue(true);

    // Act
    const output = await executeGated(async () => ({
      isAllowed: false,
      reason: "balance",
    })).result;

    // Assert
    expect(canGetEmailBonusMock).toHaveBeenCalledWith("user-1");
    expect(output.isEmailBonusOffered).toBe(true);
    expect(output.content).toContain(formatEmailBonusAmount());
    expect(output.content).toContain("confirming their email at /account");
    expect(output.refusalReason).toBe("balance");
  });

  it("offers no bonus in a refusal for the image limit", async () => {
    // Arrange
    canGetEmailBonusMock.mockResolvedValue(true);

    // Act
    const output = await executeGated(async () => ({
      isAllowed: false,
      reason: "limit",
    })).result;

    // Assert
    expect(canGetEmailBonusMock).not.toHaveBeenCalled();
    expect(output.isEmailBonusOffered).toBeUndefined();
    expect(output.content).not.toContain("email");
  });

  it.each(["limit", "balance"] as const)(
    "calls no model and costs nothing when refused for %s",
    async (reason) => {
      // Arrange
      const model = useModelStreaming([]);

      // Act
      const { result, usageAccumulator } = executeGated(async () => ({
        isAllowed: false,
        reason,
      }));
      const output = await result;

      // Assert
      expect(model.doStreamCalls).toHaveLength(0);
      expect(output.imageUrl).toBeUndefined();
      expect(output.content).toContain("Nothing was charged");
      expect(output.refusalReason).toBe(reason);
      expect(output.isEmailBonusOffered).toBeUndefined();
      expect(usageAccumulator).toEqual(createImageUsageAccumulator());
    }
  );

  it("settles the reservation after the image is made", async () => {
    // Arrange
    useModelStreaming([]);
    const settle = vi.fn();

    // Act
    const { result, usageAccumulator } = executeGated(async () => ({
      isAllowed: true,
      settle,
    }));
    const output = await result;

    // Assert
    expect(output.refusalReason).toBeUndefined();
    expect(usageAccumulator.generationCount).toBe(1);
    expect(settle).toHaveBeenCalledTimes(1);
  });
});
