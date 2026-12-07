import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import type { ImageGenInput } from "../image/types";

// The multimodal image provider runs through the REAL `streamText` here, with a
// mock model that emits a file and a gateway cost. The only wrapper around the
// SDK is a pass-through proxy that can fire the stop at the moment the
// `finish-step` part is delivered, which a model cannot time on its own: the SDK
// builds that part when the model stream ends.

const { modelHolder, stopHolder } = vi.hoisted(() => ({
  modelHolder: { current: undefined as MockLanguageModelV3 | undefined },
  stopHolder: { beforeFinishStep: undefined as (() => void) | undefined },
}));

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
vi.mock("@/lib/ai/recraft-client", () => ({
  generateRecraftImage: vi.fn(),
  isRecraftModel: () => false,
}));
vi.mock("@/lib/db/query/document/get-document-by-generation-id", () => ({
  getDocumentByGenerationId: vi.fn(),
}));

import { resolveImageProvider } from "../image/providers";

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
});
