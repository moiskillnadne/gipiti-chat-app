import { GatewayInternalServerError } from "@ai-sdk/gateway";
import { streamText } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT_TURN_MAX_RETRIES } from "@/lib/ai/sdk-retries";
import { toStreamErrorCode } from "../stream-error-code";

const HTTP_SERVICE_UNAVAILABLE = 503;
const DEFAULT_SDK_ATTEMPTS = 3;

type ErrorChunk = { type: string; errorText?: string };

/** A model whose every request fails with a retryable gateway error. */
const buildFailingModel = () =>
  new MockLanguageModelV3({
    doStream: () =>
      Promise.reject(
        new GatewayInternalServerError({
          message: "upstream is down",
          statusCode: HTTP_SERVICE_UNAVAILABLE,
        })
      ),
  });

const readErrorChunk = async (
  stream: ReadableStream<ErrorChunk>
): Promise<ErrorChunk | undefined> => {
  let errorChunk: ErrorChunk | undefined;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return errorChunk;
    }
    if (value.type === "error") {
      errorChunk = value;
    }
  }
};

describe("SDK retries on a retryable gateway error", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("makes one request and reports the error when retries are off", async () => {
    // Arrange
    const model = buildFailingModel();
    const result = streamText({
      model,
      prompt: "hi",
      maxRetries: CHAT_TURN_MAX_RETRIES,
      onError: vi.fn(),
    });

    // Act
    const errorChunk = await readErrorChunk(
      result.toUIMessageStream({ onError: toStreamErrorCode })
    );

    // Assert
    expect(model.doStreamCalls).toHaveLength(1);
    expect(errorChunk?.errorText).toBe("chat_stream:unavailable");
  });

  it("control: retries with the SDK default and still classifies the error", async () => {
    // Arrange
    vi.useFakeTimers();
    const model = buildFailingModel();
    const result = streamText({ model, prompt: "hi", onError: vi.fn() });

    // Act
    const reading = readErrorChunk(
      result.toUIMessageStream({ onError: toStreamErrorCode })
    );
    await vi.runAllTimersAsync();
    const errorChunk = await reading;

    // Assert
    expect(model.doStreamCalls).toHaveLength(DEFAULT_SDK_ATTEMPTS);
    expect(errorChunk?.errorText).toBe("chat_stream:unavailable");
  });
});
