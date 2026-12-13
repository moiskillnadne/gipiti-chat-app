import type {
  LanguageModelV3StreamPart,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import { MockLanguageModelV3, MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import type { ImageGenInput } from "../image/types";

// The multimodal image provider runs through the REAL `streamText` here, with a
// mock model that emits a file and a gateway cost. The only wrapper around the
// SDK is a pass-through proxy that can fire the stop at the moment the
// `finish-step` part is delivered, which a model cannot time on its own: the SDK
// builds that part when the model stream ends.

const { modelHolder, stopHolder, resolveLatestImageUrlMock } = vi.hoisted(
  () => ({
    modelHolder: {
      current: undefined as
        | MockLanguageModelV3
        | MockLanguageModelV4
        | undefined,
    },
    stopHolder: { beforeFinishStep: undefined as (() => void) | undefined },
    resolveLatestImageUrlMock: vi.fn(),
  })
);

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();

  const withStopBeforeFinishStep = async function* (
    stream: AsyncIterable<{ type: string }>
  ) {
    for await (const part of stream) {
      if (part.type === "finish-step") {
        stopHolder.beforeFinishStep?.();
      }
      yield part;
    }
  };

  return {
    ...actual,
    streamText: (...args: Parameters<typeof actual.streamText>) => {
      const result = actual.streamText(...args);
      return new Proxy(result, {
        get: (target, property) => {
          if (property === "stream") {
            return withStopBeforeFinishStep(target.stream);
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  };
});

vi.mock("@/lib/ai/providers", () => ({
  myProvider: {
    languageModel: () => {
      if (!modelHolder.current) {
        throw new Error("The test did not set a model");
      }
      return modelHolder.current;
    },
  },
}));
vi.mock("@/lib/ai/media-upload", () => ({
  generateImageGenerationId: () => "generated-id",
}));
vi.mock("@/lib/ai/resolve-latest-image", () => ({
  resolveLatestImageUrl: resolveLatestImageUrlMock,
}));
vi.mock("@/lib/ai/recraft-client", () => ({
  generateRecraftImage: vi.fn(),
  isRecraftModel: () => false,
}));
vi.mock("@/lib/db/query/document/get-document-by-generation-id", () => ({
  getDocumentByGenerationId: vi.fn(),
}));

import { resolveImageProvider } from "../image/providers";

const ANY_URL_PATTERN = /.*/;
const IMAGE_BASE64 = "aGVsbG8gaW1hZ2U=";
const IMAGE_BYTES = new Uint8Array(Buffer.from(IMAGE_BASE64, "base64"));
const GATEWAY_COST_USD = "0.04";

const finishPart: LanguageModelV3StreamPart = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  providerMetadata: { gateway: { cost: GATEWAY_COST_USD } },
};

const finishPartV4: LanguageModelV4StreamPart = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  providerMetadata: { gateway: { cost: GATEWAY_COST_USD } },
};

/** A V4 model (only V4 can emit `reasoning-file`) that streams the given parts. */
const buildV4Model = (
  parts: LanguageModelV4StreamPart[]
): MockLanguageModelV4 =>
  new MockLanguageModelV4({
    // Like the gateway: a URL is passed on, never downloaded.
    supportedUrls: { "*/*": [ANY_URL_PATTERN] },
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          for (const part of parts) {
            controller.enqueue(part);
          }
          controller.enqueue(finishPartV4);
          controller.close();
        },
      }),
    }),
  });

const REASONING_BASE64 = "cmVhc29uaW5nIGltYWdl";

const buildInput = (abortSignal: AbortSignal): ImageGenInput => ({
  modelId: "image-test-model",
  prompt: "a red fox",
  settings: undefined,
  uiMessages: [
    {
      id: "message-1",
      role: "user",
      parts: [{ type: "text", text: "a red fox" }],
    },
  ] as ChatMessage[],
  abortSignal,
  onReasoning: vi.fn(),
});

const buildImageModel = (fileData: string | Uint8Array): MockLanguageModelV3 =>
  new MockLanguageModelV3({
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({
            type: "file",
            mediaType: "image/png",
            data: fileData,
          });
          controller.enqueue(finishPart);
          controller.close();
        },
      }),
    }),
  });

describe("multimodal image provider with the real streamText", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    stopHolder.beforeFinishStep = undefined;
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("still returns the image and its cost when the stop lands after the step finished", async () => {
    // Arrange
    const abortController = new AbortController();
    modelHolder.current = buildImageModel(IMAGE_BASE64);
    stopHolder.beforeFinishStep = () =>
      abortController.abort(new DOMException("stopped", "AbortError"));

    // Act
    const result = await resolveImageProvider("image-test-model")(
      buildInput(abortController.signal)
    );

    // Assert
    expect(result.base64).toBe(IMAGE_BASE64);
    expect(result.costUsd).toBeCloseTo(0.04, 12);
  });

  it("returns an image the model sent as bytes", async () => {
    // Arrange
    modelHolder.current = buildImageModel(IMAGE_BYTES);

    // Act
    const result = await resolveImageProvider("image-test-model")(
      buildInput(new AbortController().signal)
    );

    // Assert
    expect(result.base64).toBe(IMAGE_BASE64);
    expect(result.mediaType).toBe("image/png");
    expect(result.costUsd).toBeCloseTo(0.04, 12);
  });

  it("takes the file part over a reasoning file", async () => {
    // Arrange
    modelHolder.current = buildV4Model([
      {
        type: "reasoning-file",
        mediaType: "image/jpeg",
        data: { type: "data", data: REASONING_BASE64 },
      },
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: IMAGE_BASE64 },
      },
    ]);
    const warn = vi.spyOn(console, "warn");

    // Act
    const result = await resolveImageProvider("image-test-model")(
      buildInput(new AbortController().signal)
    );

    // Assert
    expect(result.base64).toBe(IMAGE_BASE64);
    expect(result.mediaType).toBe("image/png");
    expect(warn).not.toHaveBeenCalledWith(
      "[image-generation] using the file from reasoning",
      expect.anything()
    );
  });

  it("falls back to a reasoning file when no file part arrives, and warns", async () => {
    // Arrange
    modelHolder.current = buildV4Model([
      {
        type: "reasoning-file",
        mediaType: "image/jpeg",
        data: { type: "data", data: REASONING_BASE64 },
      },
    ]);
    const warn = vi.spyOn(console, "warn");

    // Act
    const result = await resolveImageProvider("image-test-model")(
      buildInput(new AbortController().signal)
    );

    // Assert
    expect(result.base64).toBe(REASONING_BASE64);
    expect(result.mediaType).toBe("image/jpeg");
    expect(result.costUsd).toBeCloseTo(0.04, 12);
    expect(warn).toHaveBeenCalledWith(
      "[image-generation] using the file from reasoning",
      expect.objectContaining({ modelId: "image-test-model" })
    );
  });

  it("sends the current image as one user turn of text and a file part", async () => {
    // Arrange
    const sourceUrl = "https://store.public.blob.vercel-storage.com/source.png";
    resolveLatestImageUrlMock.mockReturnValue(sourceUrl);
    const model = buildV4Model([
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: IMAGE_BASE64 },
      },
    ]);
    modelHolder.current = model;
    const logWarnings = vi.fn();
    const originalLogger = globalThis.AI_SDK_LOG_WARNINGS;
    globalThis.AI_SDK_LOG_WARNINGS = logWarnings;

    try {
      // Act
      await resolveImageProvider("image-test-model")(
        buildInput(new AbortController().signal)
      );
    } finally {
      globalThis.AI_SDK_LOG_WARNINGS = originalLogger;
      resolveLatestImageUrlMock.mockReset();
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
