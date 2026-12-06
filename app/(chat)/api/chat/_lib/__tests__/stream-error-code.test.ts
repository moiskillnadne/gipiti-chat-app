import {
  GatewayError,
  GatewayInternalServerError,
  GatewayRateLimitError,
} from "@ai-sdk/gateway";
import { APICallError, RetryError, streamText } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import {
  isStreamErrorCode,
  STREAM_ERROR_CODES,
} from "@/lib/chat/stream-error-codes";
import { toStreamErrorCode } from "../stream-error-code";

const PROVIDER_SECRET_TEXT = "secret provider text: sk-live-123";

const buildApiCallError = (
  overrides: Partial<ConstructorParameters<typeof APICallError>[0]> = {}
): APICallError =>
  new APICallError({
    message: PROVIDER_SECRET_TEXT,
    url: "https://example.test/v1/chat",
    requestBodyValues: {},
    ...overrides,
  });

const wrapInRetryError = (lastError: unknown): RetryError =>
  new RetryError({
    message: PROVIDER_SECRET_TEXT,
    reason: "maxRetriesExceeded",
    errors: [lastError],
  });

describe("toStreamErrorCode", () => {
  it.each([
    [413, "chat_stream:too_large"],
    [429, "chat_stream:rate_limited"],
    [502, "chat_stream:unavailable"],
    [503, "chat_stream:unavailable"],
    [504, "chat_stream:unavailable"],
    [500, "chat_stream:failed"],
    [401, "chat_stream:failed"],
  ])("maps an API call error with status %i to %s", (statusCode, expected) => {
    expect(toStreamErrorCode(buildApiCallError({ statusCode }))).toBe(expected);
  });

  it("maps a 400 with a context_length_exceeded code in the response body", () => {
    const error = buildApiCallError({
      statusCode: 400,
      responseBody: JSON.stringify({
        error: { code: "context_length_exceeded" },
      }),
    });
    expect(toStreamErrorCode(error)).toBe("chat_stream:context_too_long");
  });

  it("maps a 400 with a structured code in the parsed data", () => {
    const error = buildApiCallError({
      statusCode: 400,
      data: { error: { type: "model_context_window_exceeded" } },
    });
    expect(toStreamErrorCode(error)).toBe("chat_stream:context_too_long");
  });

  it("does not call an unattributed 400 a context failure", () => {
    const error = buildApiCallError({
      statusCode: 400,
      message: "maximum context length exceeded",
      responseBody: "not json",
    });
    expect(toStreamErrorCode(error)).toBe("chat_stream:failed");
  });

  it("unwraps a RetryError to its last error", () => {
    const error = wrapInRetryError(buildApiCallError({ statusCode: 429 }));
    expect(toStreamErrorCode(error)).toBe("chat_stream:rate_limited");
  });

  it("finds an API call error in the cause of a gateway error", () => {
    const gatewayError = new GatewayInternalServerError({
      message: PROVIDER_SECRET_TEXT,
      cause: buildApiCallError({
        statusCode: 400,
        responseBody: JSON.stringify({ code: "context_length_exceeded" }),
      }),
    });
    expect(toStreamErrorCode(gatewayError)).toBe(
      "chat_stream:context_too_long"
    );
  });

  it("reads the status of a gateway error class", () => {
    expect(
      toStreamErrorCode(
        new GatewayRateLimitError({ message: PROVIDER_SECRET_TEXT })
      )
    ).toBe("chat_stream:rate_limited");
    expect(
      toStreamErrorCode(
        new GatewayInternalServerError({
          message: PROVIDER_SECRET_TEXT,
          statusCode: 503,
        })
      )
    ).toBe("chat_stream:unavailable");
  });

  it("reads the gateway class before the status", () => {
    const rateLimited = new GatewayRateLimitError({
      message: PROVIDER_SECRET_TEXT,
      statusCode: 500,
    });
    expect(toStreamErrorCode(rateLimited)).toBe("chat_stream:rate_limited");
    expect(toStreamErrorCode(wrapInRetryError(rateLimited))).toBe(
      "chat_stream:rate_limited"
    );

    class GatewayTimeoutError extends GatewayError {
      readonly name = "GatewayTimeoutError";
      readonly type = "timeout_error";
    }
    const timedOut = new GatewayTimeoutError({
      message: PROVIDER_SECRET_TEXT,
      statusCode: 500,
    });
    expect(toStreamErrorCode(timedOut)).toBe("chat_stream:unavailable");
  });

  it("maps a 408 status to unavailable", () => {
    expect(toStreamErrorCode(buildApiCallError({ statusCode: 408 }))).toBe(
      "chat_stream:unavailable"
    );
  });

  it("maps a call that got no HTTP answer to unavailable", () => {
    expect(toStreamErrorCode(buildApiCallError())).toBe(
      "chat_stream:unavailable"
    );
  });

  it("maps an unknown error, a string, null and undefined to failed", () => {
    expect(toStreamErrorCode(new Error(PROVIDER_SECRET_TEXT))).toBe(
      "chat_stream:failed"
    );
    expect(toStreamErrorCode(PROVIDER_SECRET_TEXT)).toBe("chat_stream:failed");
    expect(toStreamErrorCode(null)).toBe("chat_stream:failed");
    expect(toStreamErrorCode(undefined)).toBe("chat_stream:failed");
  });

  it("survives a circular cause chain and a throwing getter", () => {
    const looping = new Error("loop");
    looping.cause = looping;
    const hostile = {
      get cause(): unknown {
        throw new Error("boom");
      },
    };
    expect(toStreamErrorCode(looping)).toBe("chat_stream:failed");
    expect(toStreamErrorCode(hostile)).toBe("chat_stream:failed");
  });

  it("only ever returns a known code, never the error text", () => {
    const samples: unknown[] = [
      buildApiCallError({ statusCode: 413 }),
      wrapInRetryError(new Error(PROVIDER_SECRET_TEXT)),
      PROVIDER_SECRET_TEXT,
      { statusCode: 429, message: PROVIDER_SECRET_TEXT },
    ];
    for (const sample of samples) {
      const code = toStreamErrorCode(sample);
      expect(isStreamErrorCode(code)).toBe(true);
      expect(STREAM_ERROR_CODES).toContain(code);
      expect(code).not.toContain("secret");
    }
  });
});

describe("toUIMessageStream with toStreamErrorCode", () => {
  it("puts a code, not the provider message, into the error chunk", async () => {
    const model = new MockLanguageModelV3({
      doStream: () =>
        Promise.reject(
          buildApiCallError({ statusCode: 429, isRetryable: false })
        ),
    });
    const result = streamText({ model, prompt: "hi", maxRetries: 0 });

    const chunks: { type: string; errorText?: string }[] = [];
    const reader = result
      .toUIMessageStream({ onError: toStreamErrorCode })
      .getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value as { type: string; errorText?: string });
    }

    const errorChunk = chunks.find((chunk) => chunk.type === "error");
    expect(errorChunk?.errorText).toBe("chat_stream:rate_limited");
    expect(JSON.stringify(chunks)).not.toContain("secret provider text");
  });
});
