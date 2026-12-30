import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import ru from "../../../../../../messages/ru.json" with { type: "json" };
import type { ImageGenInput } from "../image/types";
import { buildPhotoMessages, SOURCE_IMAGE_URL } from "./fixtures/photo-message";

const { sdkGenerateImageMock, getMaxSourceImagesMock, isOpenAIImageModelMock } =
  vi.hoisted(() => ({
    sdkGenerateImageMock: vi.fn(),
    getMaxSourceImagesMock: vi.fn(),
    isOpenAIImageModelMock: vi.fn(),
  }));

vi.mock("ai", () => ({
  generateImage: sdkGenerateImageMock,
  streamText: vi.fn(),
  convertToModelMessages: vi.fn().mockResolvedValue([]),
}));
vi.mock("@ai-sdk/gateway", () => ({
  gateway: { imageModel: (modelId: string) => ({ modelId }) },
}));
vi.mock("@ai-sdk/provider", () => ({
  APICallError: { isInstance: () => false },
}));
vi.mock("@/lib/ai/media-upload", () => ({
  generateImageGenerationId: () => "generated-id",
}));
vi.mock("@/lib/ai/models", () => ({
  getDedicatedImageGatewayModelId: (modelId: string) =>
    modelId.startsWith("seedream")
      ? `bytedance/${modelId}`
      : `other/${modelId}`,
  getMaxSourceImages: getMaxSourceImagesMock,
  getModelById: vi.fn(),
  getOpenAIImageGatewayModelId: (modelId: string) => modelId,
  isDedicatedImageModel: () => true,
  isOpenAIImageModel: isOpenAIImageModelMock,
}));
vi.mock("@/lib/ai/providers", () => ({
  myProvider: { languageModel: (modelId: string) => ({ modelId }) },
}));
vi.mock("@/lib/ai/recraft-client", () => ({
  generateRecraftImage: vi.fn(),
  isRecraftModel: () => false,
}));
vi.mock("@/lib/db/query/document/get-document-by-generation-id", () => ({
  getDocumentByGenerationId: vi.fn(),
}));

import { resolveImageProvider } from "../image/providers";

const PHOTO_URLS = ["first", "second", "third"].map(
  (name) => `https://store.public.blob.vercel-storage.com/${name}.png`
);

/** Answers a download with the file's first letter, to tell the photos apart. */
const fetchByName = async (url: string): Promise<Response> =>
  new Response(new TextEncoder().encode(url.split("/").at(-1)?.[0]));

const buildInput = (
  modelId: string,
  uiMessages: ChatMessage[] = []
): ImageGenInput => ({
  modelId,
  prompt: "a cat",
  settings: undefined,
  uiMessages,
  abortSignal: new AbortController().signal,
  onReasoning: vi.fn(),
});

const buildSdkResult = (mediaType: string) => ({
  image: { base64: "aGk=", mediaType },
  usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  providerMetadata: undefined,
});

describe("dedicated image provider", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getMaxSourceImagesMock.mockReturnValue(4);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.stubGlobal("fetch", vi.fn(fetchByName));
  });

  it.each(["seedream-5.5", "seedream-5.0-pro"])(
    "turns the ByteDance watermark off for %s on generation",
    async (modelId) => {
      sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/png"));

      await resolveImageProvider(modelId)(buildInput(modelId));

      expect(sdkGenerateImageMock.mock.calls[0][0].providerOptions).toEqual({
        bytedance: { watermark: false },
      });
    }
  );

  it("turns the ByteDance watermark off on an edit as well", async () => {
    sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/png"));

    await resolveImageProvider("seedream-5.5")(
      buildInput("seedream-5.5", buildPhotoMessages(SOURCE_IMAGE_URL))
    );

    const [call] = sdkGenerateImageMock.mock.calls[0];
    expect(call.prompt).toHaveProperty("images");
    expect(call.providerOptions).toEqual({ bytedance: { watermark: false } });
  });

  it("asks the SDK for no retries, so a failed image is not paid for twice", async () => {
    sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/png"));

    await resolveImageProvider("seedream-5.5")(buildInput("seedream-5.5"));

    expect(sdkGenerateImageMock.mock.calls[0][0].maxRetries).toBe(0);
  });

  it("sends no provider options to a non-ByteDance model", async () => {
    sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/png"));

    await resolveImageProvider("flux-3-image-klein")(
      buildInput("flux-3-image-klein")
    );

    expect(sdkGenerateImageMock.mock.calls[0][0]).not.toHaveProperty(
      "providerOptions"
    );
  });

  it("goes straight to text-to-image for a model without attachments", async () => {
    getMaxSourceImagesMock.mockReturnValue(0);
    sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/webp"));

    await resolveImageProvider("recraft-v4.1-flash")(
      buildInput("recraft-v4.1-flash", buildPhotoMessages(SOURCE_IMAGE_URL))
    );

    expect(fetch).not.toHaveBeenCalled();
    expect(sdkGenerateImageMock).toHaveBeenCalledTimes(1);
    expect(sdkGenerateImageMock.mock.calls[0][0].prompt).toBe("a cat");
  });

  it("reports the media type the SDK returned", async () => {
    sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/jpeg"));

    const result = await resolveImageProvider("flux-3-image-klein")(
      buildInput("flux-3-image-klein")
    );

    expect(result.mediaType).toBe("image/jpeg");
  });

  it("falls back to PNG when the SDK reports no media type", async () => {
    sdkGenerateImageMock.mockResolvedValue({
      ...buildSdkResult("image/png"),
      image: { base64: "aGk=" },
    });

    const result = await resolveImageProvider("mai-image-2.7")(
      buildInput("mai-image-2.7")
    );

    expect(result.mediaType).toBe("image/png");
  });

  it.each([
    ["a dedicated model", false],
    ["an OpenAI model", true],
  ])(
    "sends every photo of the message in order to %s",
    async (_name, isOpenAI) => {
      // Arrange
      isOpenAIImageModelMock.mockReturnValue(isOpenAI);
      sdkGenerateImageMock.mockResolvedValue(buildSdkResult("image/png"));

      // Act
      await resolveImageProvider("image-model")(
        buildInput("image-model", buildPhotoMessages(...PHOTO_URLS))
      );

      // Assert
      const { images } = sdkGenerateImageMock.mock.calls[0][0].prompt;
      expect(
        images.map((bytes: Uint8Array) => new TextDecoder().decode(bytes))
      ).toEqual(["f", "s", "t"]);
    }
  );

  it.each([
    ["a dedicated model", false],
    ["an OpenAI model", true],
  ])(
    "reports a failed edit of %s and draws nothing else",
    async (_name, isOpenAI) => {
      // Arrange
      isOpenAIImageModelMock.mockReturnValue(isOpenAI);
      sdkGenerateImageMock.mockRejectedValue(new Error("moderation"));
      vi.spyOn(console, "error").mockReturnValue(undefined);

      // Act
      const generation = resolveImageProvider("image-model")(
        buildInput("image-model", buildPhotoMessages(SOURCE_IMAGE_URL))
      );

      // Assert
      await expect(generation).rejects.toMatchObject({
        name: "ImageGenerationError",
        userMessage: ru.chat.media.imageEditFailed,
      });
      expect(sdkGenerateImageMock).toHaveBeenCalledTimes(1);
    }
  );
});
