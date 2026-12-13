import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { type ModelMessage, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildImageDataPart, buildImageUrlPart } from "../image-file-part";

const ANY_URL_PATTERN = /.*/;
const IMAGE_URL = "https://store.public.blob.vercel-storage.com/source.png";
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const DEPRECATION_SETTING = '"image" content part';

type LoggedWarning = { type: string; setting?: string };
type LoggedWarningsCall = { warnings: LoggedWarning[] };

const finishPart: LanguageModelV4StreamPart = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
};

/** Runs the messages through the real `streamText` and a mock gateway-like model. */
const runThroughSdk = async (
  messages: ModelMessage[]
): Promise<{
  userContent: unknown;
  deprecations: LoggedWarning[];
}> => {
  const model = new MockLanguageModelV4({
    // Like the gateway: a URL is passed on, never downloaded.
    supportedUrls: { "*/*": [ANY_URL_PATTERN] },
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue(finishPart);
          controller.close();
        },
      }),
    }),
  });
  const logWarnings = vi.fn<(call: LoggedWarningsCall) => void>();
  const originalLogger = globalThis.AI_SDK_LOG_WARNINGS;
  globalThis.AI_SDK_LOG_WARNINGS = logWarnings;

  try {
    const result = streamText({ model, messages });
    await result.consumeStream();
  } finally {
    globalThis.AI_SDK_LOG_WARNINGS = originalLogger;
  }

  const userMessage = model.doStreamCalls[0].prompt.find(
    (message) => message.role === "user"
  );
  const deprecations = logWarnings.mock.calls
    .flatMap(([call]) => call.warnings)
    .filter(
      (warning) =>
        warning.type === "deprecated" && warning.setting === DEPRECATION_SETTING
    );
  return { userContent: userMessage?.content, deprecations };
};

describe("buildImageUrlPart", () => {
  it("builds a file part with the top-level image type and a URL source", () => {
    const part = buildImageUrlPart(IMAGE_URL);

    expect(part).toEqual({
      type: "file",
      mediaType: "image",
      data: { type: "url", url: new URL(IMAGE_URL) },
    });
  });
});

describe("buildImageDataPart", () => {
  it("uses the given media type", () => {
    const part = buildImageDataPart(PNG_BYTES, "image/png");

    expect(part).toEqual({
      type: "file",
      mediaType: "image/png",
      data: { type: "data", data: PNG_BYTES },
    });
  });

  it("falls back to the top-level image type without a media type", () => {
    const part = buildImageDataPart(PNG_BYTES);

    expect(part).toEqual({
      type: "file",
      mediaType: "image",
      data: { type: "data", data: PNG_BYTES },
    });
  });
});

describe("image parts through the real AI SDK", () => {
  const originalLogger = globalThis.AI_SDK_LOG_WARNINGS;

  afterEach(() => {
    globalThis.AI_SDK_LOG_WARNINGS = originalLogger;
  });

  it("keeps a URL part as an image URL and logs no deprecation", async () => {
    // Arrange
    const messages: ModelMessage[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "edit it" },
          buildImageUrlPart(IMAGE_URL),
        ],
      },
    ];

    // Act
    const { userContent, deprecations } = await runThroughSdk(messages);

    // Assert
    expect(userContent).toEqual([
      { type: "text", text: "edit it" },
      {
        type: "file",
        mediaType: "image",
        data: { type: "url", url: new URL(IMAGE_URL) },
      },
    ]);
    expect(deprecations).toEqual([]);
  });

  it("detects the subtype of a bytes part and logs no deprecation", async () => {
    // Arrange
    const messages: ModelMessage[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "use it" },
          buildImageDataPart(PNG_BYTES),
        ],
      },
    ];

    // Act
    const { userContent, deprecations } = await runThroughSdk(messages);

    // Assert
    expect(userContent).toMatchObject([
      { type: "text", text: "use it" },
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: PNG_BYTES },
      },
    ]);
    expect(deprecations).toEqual([]);
  });

  it("control: the old image part does log the deprecation in this harness", async () => {
    // Arrange
    const messages: ModelMessage[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "edit it" },
          { type: "image", image: new URL(IMAGE_URL) },
        ],
      },
    ];

    // Act
    const { deprecations } = await runThroughSdk(messages);

    // Assert
    expect(deprecations).toHaveLength(1);
  });
});
