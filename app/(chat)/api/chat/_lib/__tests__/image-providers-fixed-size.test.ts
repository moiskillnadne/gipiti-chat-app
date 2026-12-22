import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getModelById } from "@/lib/ai/models";
import type { ChatMessage } from "@/lib/types";
import {
  FIXED_IMAGE_SIZE_TABLES,
  resolveFixedImageSize,
} from "../image/fixed-image-sizes";
import type { ImageGenInput } from "../image/types";

const { sdkGenerateImageMock, resolveLatestImageUrlMock } = vi.hoisted(() => ({
  sdkGenerateImageMock: vi.fn(),
  resolveLatestImageUrlMock: vi.fn(),
}));

vi.mock("ai", () => ({
  generateImage: sdkGenerateImageMock,
  streamText: vi.fn(),
  convertToModelMessages: vi.fn().mockResolvedValue([]),
}));
vi.mock("@ai-sdk/gateway", () => ({
  gateway: { imageModel: (modelId: string) => ({ modelId }) },
}));
vi.mock("@/lib/ai/media-upload", () => ({
  generateImageGenerationId: () => "generated-id",
}));
vi.mock("@/lib/ai/providers", () => ({
  myProvider: { languageModel: (modelId: string) => ({ modelId }) },
}));
vi.mock("@/lib/ai/resolve-latest-image", () => ({
  resolveLatestImageUrl: resolveLatestImageUrlMock,
}));
vi.mock("@/lib/db/query/document/get-document-by-generation-id", () => ({
  getDocumentByGenerationId: vi.fn(),
}));

import { resolveImageProvider } from "../image/providers";

const SOURCE_IMAGE_URL =
  "https://store.public.blob.vercel-storage.com/source.png";

const FIXED_SIZE_MODELS = [
  {
    id: "flux-3.1-image",
    gatewayId: "bfl/flux-3.1-image",
    sizes: { "1:1": "1024x1024", "16:9": "1344x768", "9:16": "768x1344" },
  },
  {
    id: "minimax-h3-image",
    gatewayId: "minimax/minimax-h3-image",
    sizes: { "1:1": "1440x1440", "16:9": "1920x1080", "9:16": "1080x1920" },
  },
  {
    id: "recraft-v4.1-pro",
    gatewayId: "recraft/recraft-v4.1-pro",
    sizes: {
      "1:1": "2048x2048",
      "4:3": "2432x1792",
      "3:4": "1792x2432",
      "16:9": "2688x1536",
      "9:16": "1536x2688",
      "3:2": "2560x1664",
      "2:3": "1664x2560",
    },
  },
  {
    id: "muse-image-2.0",
    gatewayId: "meta/muse-image-2.0",
    sizes: {
      "1:1": "1536x1536",
      "4:3": "1792x1344",
      "3:4": "1344x1792",
      "16:9": "2048x1152",
      "9:16": "1152x2048",
      "3:2": "1824x1216",
      "2:3": "1216x1824",
    },
  },
] as const;

const buildInput = (modelId: string, aspectRatio?: string): ImageGenInput => ({
  modelId,
  prompt: "a cat",
  settings: aspectRatio ? { aspectRatio } : undefined,
  uiMessages: [] as ChatMessage[],
  abortSignal: new AbortController().signal,
  onReasoning: vi.fn(),
});

const sdkResult = {
  image: { base64: "aGk=", mediaType: "image/webp" },
  usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  providerMetadata: { gateway: { cost: "0.015" } },
};

describe("fixed image size tables", () => {
  it.each(FIXED_SIZE_MODELS)(
    "has a size for every ratio $id offers and nothing else",
    ({ id, gatewayId, sizes }) => {
      const offered = (
        getModelById(id)?.imageGenConfig?.aspectRatio?.options ?? []
      ).map((option) => option.value);

      expect(
        Object.keys(FIXED_IMAGE_SIZE_TABLES[gatewayId].sizes).sort()
      ).toEqual([...offered].sort());
      for (const ratio of offered) {
        expect(resolveFixedImageSize(gatewayId, ratio)).toBe(
          sizes[ratio as keyof typeof sizes]
        );
      }
    }
  );

  it.each(FIXED_SIZE_MODELS)(
    "falls back to the square size, never to nothing, for $id",
    ({ gatewayId, sizes }) => {
      expect(resolveFixedImageSize(gatewayId, undefined)).toBe(sizes["1:1"]);
      expect(resolveFixedImageSize(gatewayId, "21:9")).toBe(sizes["1:1"]);
    }
  );

  it("has no table for a model that takes aspectRatio", () => {
    expect(resolveFixedImageSize("bfl/flux-3-image-klein", "16:9")).toBe(
      undefined
    );
  });
});

describe("dedicated provider with a fixed size", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    sdkGenerateImageMock.mockResolvedValue(sdkResult);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array(4), { status: 200 }))
    );
  });

  it.each(FIXED_SIZE_MODELS)(
    "sends the size of the picked ratio and no aspectRatio for $id",
    async ({ id, sizes }) => {
      for (const [ratio, size] of Object.entries(sizes)) {
        sdkGenerateImageMock.mockClear();

        await resolveImageProvider(id)(buildInput(id, ratio));

        const call = sdkGenerateImageMock.mock.calls[0][0];
        expect(call.size).toBe(size);
        expect(call).not.toHaveProperty("aspectRatio");
      }
    }
  );

  it.each(FIXED_SIZE_MODELS)(
    "still sends a size when the settings are missing for $id",
    async ({ id, sizes }) => {
      await resolveImageProvider(id)(buildInput(id));

      const call = sdkGenerateImageMock.mock.calls[0][0];
      expect(call.size).toBe(sizes["1:1"]);
      expect(call).not.toHaveProperty("aspectRatio");
    }
  );

  it.each(FIXED_SIZE_MODELS)(
    "sends the size and no aspectRatio on an edit for $id",
    async ({ id, sizes }) => {
      resolveLatestImageUrlMock.mockReturnValue(SOURCE_IMAGE_URL);

      await resolveImageProvider(id)(buildInput(id, "16:9"));

      const call = sdkGenerateImageMock.mock.calls[0][0];
      expect(call.prompt).toHaveProperty("images");
      expect(call.size).toBe(sizes["16:9"]);
      expect(call).not.toHaveProperty("aspectRatio");
    }
  );

  it("sends the Recraft Pro size to the text-only retry when the edit is rejected", async () => {
    resolveLatestImageUrlMock.mockReturnValue(SOURCE_IMAGE_URL);
    sdkGenerateImageMock.mockRejectedValueOnce(
      new Error("Provider recraft does not support image editing inputs")
    );

    const result = await resolveImageProvider("recraft-v4.1-pro")(
      buildInput("recraft-v4.1-pro", "16:9")
    );

    expect(sdkGenerateImageMock).toHaveBeenCalledTimes(2);
    const [editCall, textCall] = sdkGenerateImageMock.mock.calls.map(
      ([call]) => call
    );
    expect(editCall.prompt).toHaveProperty("images");
    expect(editCall.size).toBe("2688x1536");
    expect(textCall.prompt).toBe("a cat");
    expect(textCall.size).toBe("2688x1536");
    expect(textCall).not.toHaveProperty("aspectRatio");
    expect(result.mediaType).toBe("image/webp");
  });

  it("asks MiniMax H3 for WebP and reports the media type and cost", async () => {
    const result = await resolveImageProvider("minimax-h3-image")(
      buildInput("minimax-h3-image", "1:1")
    );

    expect(sdkGenerateImageMock.mock.calls[0][0].providerOptions).toEqual({
      minimax: { outputFormat: "webp" },
    });
    expect(result.mediaType).toBe("image/webp");
    expect(result.costUsd).toBe(0.015);
  });

  it("sends FLUX 3.1 Image no provider options", async () => {
    await resolveImageProvider("flux-3.1-image")(
      buildInput("flux-3.1-image", "1:1")
    );

    expect(sdkGenerateImageMock.mock.calls[0][0]).not.toHaveProperty(
      "providerOptions"
    );
  });

  it("goes straight to text-to-image for Recraft Flash V2, with no size", async () => {
    resolveLatestImageUrlMock.mockReturnValue(SOURCE_IMAGE_URL);

    await resolveImageProvider("recraft-v4.1-flash-v2")(
      buildInput("recraft-v4.1-flash-v2")
    );

    const call = sdkGenerateImageMock.mock.calls[0][0];
    expect(fetch).not.toHaveBeenCalled();
    expect(call.prompt).toBe("a cat");
    expect(call).not.toHaveProperty("size");
    expect(call).not.toHaveProperty("aspectRatio");
  });
});
