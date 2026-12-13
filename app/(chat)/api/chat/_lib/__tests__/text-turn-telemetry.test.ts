import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { type ModelMessage, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

const envState = vi.hoisted(() => ({ isProduction: true }));

vi.mock("@/server/env", () => ({
  get isProductionEnvironment() {
    return envState.isProduction;
  },
}));

import {
  buildTextTurnTelemetry,
  type TextTurnTracer,
} from "@/app/(chat)/api/chat/_lib/text-turn-telemetry";

type Attributes = Record<string, unknown>;
type SpanOptions = { attributes?: Attributes };

type RecordedSpan = { name: string; attributes: Attributes; isEnded: boolean };

/** A tracer that only records the spans it starts. */
const createRecordingTracer = (): {
  tracer: TextTurnTracer;
  spans: RecordedSpan[];
} => {
  const spans: RecordedSpan[] = [];
  const tracer = {
    startSpan: (name: string, options?: SpanOptions) => {
      const recorded: RecordedSpan = {
        name,
        attributes: { ...options?.attributes },
        isEnded: false,
      };
      spans.push(recorded);
      const span = {
        setAttribute: (key: string, value: unknown) => {
          recorded.attributes[key] = value;
          return span;
        },
        setAttributes: (attributes: Attributes) => {
          Object.assign(recorded.attributes, attributes);
          return span;
        },
        addEvent: () => span,
        setStatus: () => span,
        updateName: () => span,
        end: () => {
          recorded.isEnded = true;
        },
        isRecording: () => true,
        recordException: () => span,
        addLink: () => span,
        addLinks: () => span,
        spanContext: () => ({
          traceId: "00000000000000000000000000000001",
          spanId: "0000000000000001",
          traceFlags: 1,
        }),
      };
      return span;
    },
    startActiveSpan: () => {
      throw new Error("startActiveSpan is not used by LegacyOpenTelemetry");
    },
  };
  return { tracer: tracer as unknown as TextTurnTracer, spans };
};

const buildModel = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "text-start", id: "t1" });
          controller.enqueue({ type: "text-delta", id: "t1", delta: "hi" });
          controller.enqueue({ type: "text-end", id: "t1" });
          controller.enqueue({
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
          });
          controller.close();
        },
      }),
    }),
  });

const INLINE_IMAGE_BYTES = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);

const inlineImageMessages: ModelMessage[] = [
  {
    role: "user",
    content: [
      { type: "text", text: "look" },
      {
        type: "file",
        mediaType: "image/png",
        data: { type: "data", data: INLINE_IMAGE_BYTES },
      },
    ],
  },
];

const runTurn = async (
  telemetry: ReturnType<typeof buildTextTurnTelemetry>
) => {
  const result = streamText({ model: buildModel(), prompt: "hi", telemetry });
  await result.text;
};

const recordedPromptAttributes = (spans: RecordedSpan[]): unknown[] =>
  spans.flatMap((span) =>
    Object.keys(span.attributes)
      .filter((key) => key.startsWith("ai.prompt"))
      .map((key) => span.attributes[key])
  );

describe("buildTextTurnTelemetry", () => {
  beforeEach(() => {
    envState.isProduction = true;
  });

  it("records an ai.streamText span in production through the per-call integration", async () => {
    // Arrange
    const { tracer, spans } = createRecordingTracer();

    // Act
    await runTurn(buildTextTurnTelemetry(tracer));

    // Assert
    const rootSpan = spans.find((span) => span.name === "ai.streamText");
    expect(rootSpan?.isEnded).toBe(true);
    expect(rootSpan?.attributes["ai.telemetry.functionId"]).toBe("stream-text");
    expect(spans.map((span) => span.name)).toContain("ai.streamText.doStream");
    // Per call only: nothing was registered for the other `ai` calls.
    expect(globalThis.AI_SDK_TELEMETRY_INTEGRATIONS ?? []).toEqual([]);
  });

  it("records nothing outside production", async () => {
    // Arrange
    envState.isProduction = false;
    const { tracer, spans } = createRecordingTracer();

    // Act
    await runTurn(buildTextTurnTelemetry(tracer));

    // Assert
    expect(spans).toEqual([]);
  });

  it("records nothing when no integration is given and none is registered globally", async () => {
    // Arrange
    const { spans } = createRecordingTracer();

    // Act
    await runTurn({ isEnabled: true, functionId: "stream-text" });

    // Assert
    expect(spans).toEqual([]);
  });

  it("records the prompt by default", async () => {
    // Arrange
    const { tracer, spans } = createRecordingTracer();

    // Act
    await runTurn(buildTextTurnTelemetry(tracer));

    // Assert
    expect(recordedPromptAttributes(spans).length).toBeGreaterThan(0);
  });

  it("records no prompt when inputs are turned off, so inline bytes are not copied", async () => {
    // Arrange
    const { tracer, spans } = createRecordingTracer();
    const telemetry = buildTextTurnTelemetry(tracer, {
      shouldRecordInputs: false,
    });

    // Act
    const result = streamText({
      model: buildModel(),
      messages: inlineImageMessages,
      telemetry,
    });
    await result.text;

    // Assert
    expect(spans.length).toBeGreaterThan(0);
    expect(recordedPromptAttributes(spans)).toEqual([]);
  });
});
