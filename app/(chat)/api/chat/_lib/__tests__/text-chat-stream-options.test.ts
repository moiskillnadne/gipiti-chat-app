import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { isStepCount, streamText, tool, toUIMessageStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import z from "zod/v4";
import {
  ToolFailedError,
  withSafeToolErrors,
} from "@/lib/ai/tools/with-safe-tool-errors";

vi.mock("server-only", () => ({}));

import { TEXT_UI_STREAM_OPTIONS } from "../handlers/text-chat";
import { toStreamErrorCode } from "../stream-error-code";

const CHAT_API_DIR = join(process.cwd(), "app/(chat)/api/chat");
const CALL_WINDOW_CHARS = 300;
// The text just before a `toUIMessageStream(` call: the wrapper's opening.
const WRAPPED_CALL_PREFIX = /adaptUiChunksForClients\(\s*[\w.]*$/;
const TEXT_HANDLER_PATH = join(CHAT_API_DIR, "_lib/handlers/text-chat.ts");
const GENERATE_IMAGE_PATH = join(
  process.cwd(),
  "lib/ai/tools/generate-image.ts"
);

const listSourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return entry === "__tests__" ? [] : listSourceFiles(path);
    }
    return path.endsWith(".ts") ? [path] : [];
  });

describe("text chat UI stream options", () => {
  it("sends error chunks through the code classifier", () => {
    expect(TEXT_UI_STREAM_OPTIONS.onError).toBe(toStreamErrorCode);
  });

  it("does not redact tool errors, because the tools throw only a safe message", () => {
    expect(TEXT_UI_STREAM_OPTIONS.redactToolErrors).toBe(false);
  });
});

describe("toUIMessageStream calls in the chat API", () => {
  it("every call passes an onError (directly or through the shared options)", () => {
    const offenders = listSourceFiles(CHAT_API_DIR).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      return [...source.matchAll(/toUIMessageStream\(/g)]
        .map((match) =>
          source.slice(match.index, match.index + CALL_WINDOW_CHARS)
        )
        .filter(
          (call) =>
            !(call.includes("onError") || call.includes("_STREAM_OPTIONS"))
        )
        .map(() => path);
    });

    expect(offenders).toEqual([]);
  });
});

describe("text handler UI stream wiring", () => {
  it("passes every toUIMessageStream result through adaptUiChunksForClients", () => {
    const source = readFileSync(TEXT_HANDLER_PATH, "utf8");
    const calls = [...source.matchAll(/toUIMessageStream\(/g)];

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      const before = source.slice(
        Math.max(0, call.index - CALL_WINDOW_CHARS),
        call.index
      );
      expect(before).toMatch(WRAPPED_CALL_PREFIX);
    }
  });
});

describe("generateImage streamText calls", () => {
  it("every streamText call sets maxRetries to CHAT_TURN_MAX_RETRIES", () => {
    const source = readFileSync(GENERATE_IMAGE_PATH, "utf8");
    const callCount = [...source.matchAll(/streamText\(/g)].length;
    const retryCount = [
      ...source.matchAll(/maxRetries:\s*CHAT_TURN_MAX_RETRIES/g),
    ].length;

    expect(callCount).toBe(2);
    expect(retryCount).toBe(callCount);
  });
});

// End to end on the real SDK: a failing tool must give the model and the UI the
// same safe text, and the SDK must not warn about a mismatch.

type ToolErrorChunk = { type: string; errorText?: string; toolCallId?: string };

const ANY_URL_PATTERN = /.*/;
const SECRET_TEXT =
  "DB host db-internal-7 refused the connection (code ORDER_LOOKUP_7731)";
const MISMATCH_WARNING = "differs from the error text";
// The SDK renders an Error as "<name>: <message>" for the model and the UI.
const SAFE_TOOL_MESSAGE = `ToolFailedError: ${new ToolFailedError("lookupOrder").message}`;

const buildFinishPart = (
  unified: "stop" | "tool-calls"
): LanguageModelV4StreamPart => ({
  type: "finish",
  finishReason: { unified, raw: unified },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
});

const buildToolCallModel = (toolInput: string): MockLanguageModelV4 => {
  let callCount = 0;
  return new MockLanguageModelV4({
    supportedUrls: { "*/*": [ANY_URL_PATTERN] },
    doStream: () => {
      callCount += 1;
      const parts: LanguageModelV4StreamPart[] =
        callCount === 1
          ? [
              {
                type: "tool-call",
                toolCallId: "call-1",
                toolName: "lookupOrder",
                input: toolInput,
              },
            ]
          : [
              { type: "reasoning-start", id: "r1" },
              { type: "reasoning-delta", id: "r1", delta: "The tool failed." },
              { type: "reasoning-end", id: "r1" },
              { type: "text-start", id: "t1" },
              { type: "text-delta", id: "t1", delta: "It did not work." },
              { type: "text-end", id: "t1" },
            ];
      return Promise.resolve({
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            for (const part of parts) {
              controller.enqueue(part);
            }
            controller.enqueue(
              buildFinishPart(callCount === 1 ? "tool-calls" : "stop")
            );
            controller.close();
          },
        }),
      });
    },
  });
};

const buildThrowingTools = () => ({
  lookupOrder: tool({
    inputSchema: z.object({ orderId: z.string() }),
    execute: (): Promise<string> => Promise.reject(new Error(SECRET_TEXT)),
  }),
});

const runTurn = async ({
  tools,
  toolInput,
  streamOptions,
}: {
  tools: ReturnType<typeof buildThrowingTools>;
  toolInput: string;
  streamOptions: Record<string, unknown>;
}): Promise<{
  model: MockLanguageModelV4;
  chunks: ToolErrorChunk[];
  warnings: string[];
}> => {
  const model = buildToolCallModel(toolInput);
  const warnings: string[] = [];
  const originalLogger = globalThis.AI_SDK_LOG_WARNINGS;
  globalThis.AI_SDK_LOG_WARNINGS = ({ warnings: logged }) => {
    warnings.push(JSON.stringify(logged));
  };
  try {
    const result = streamText({
      model,
      prompt: "where is my order",
      tools,
      stopWhen: isStepCount(3),
    });
    const chunks: ToolErrorChunk[] = [];
    const reader = toUIMessageStream({
      stream: result.stream,
      tools,
      ...streamOptions,
    }).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value as ToolErrorChunk);
    }
    return { model, chunks, warnings };
  } finally {
    globalThis.AI_SDK_LOG_WARNINGS = originalLogger;
  }
};

const readModelToolResultText = (model: MockLanguageModelV4): string => {
  const toolMessage = model.doStreamCalls[1].prompt.find(
    (message) => message.role === "tool"
  );
  const toolResult = (
    toolMessage?.content as { type: string; output: { value: unknown } }[]
  ).find((part) => part.type === "tool-result");
  return String(toolResult?.output.value);
};

describe("tool errors on the real SDK stream", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("gives the model and the UI the same safe text, with no mismatch warning", async () => {
    // Arrange
    const tools = withSafeToolErrors(buildThrowingTools(), {
      chatId: "chat-1",
    });

    // Act
    const { model, chunks, warnings } = await runTurn({
      tools,
      toolInput: JSON.stringify({ orderId: "42" }),
      streamOptions: TEXT_UI_STREAM_OPTIONS,
    });

    // Assert
    const errorChunk = chunks.find(
      (chunk) => chunk.type === "tool-output-error"
    );
    expect(errorChunk?.errorText).toBe(SAFE_TOOL_MESSAGE);
    expect(errorChunk?.errorText).not.toContain("db-internal-7");
    expect(readModelToolResultText(model)).toBe(SAFE_TOOL_MESSAGE);
    expect(warnings.join("")).not.toContain(MISMATCH_WARNING);
  });

  it("control: an unwrapped tool with redaction on logs the mismatch warning", async () => {
    // Arrange
    const tools = buildThrowingTools();

    // Act
    const { chunks, warnings } = await runTurn({
      tools,
      toolInput: JSON.stringify({ orderId: "42" }),
      streamOptions: { ...TEXT_UI_STREAM_OPTIONS, redactToolErrors: true },
    });

    // Assert
    const errorChunk = chunks.find(
      (chunk) => chunk.type === "tool-output-error"
    );
    expect(errorChunk?.errorText).toBe(
      toStreamErrorCode(new Error(SECRET_TEXT))
    );
    expect(warnings.join("")).toContain(MISMATCH_WARNING);
  });

  it("an invalid tool input gives the UI the model's text, with no warning", async () => {
    // Arrange
    const tools = withSafeToolErrors(buildThrowingTools(), {
      chatId: "chat-1",
    });

    // Act
    const { model, chunks, warnings } = await runTurn({
      tools,
      toolInput: JSON.stringify({ orderId: 42 }),
      streamOptions: TEXT_UI_STREAM_OPTIONS,
    });

    // Assert
    const errorChunk = chunks.find(
      (chunk) => chunk.type === "tool-input-error"
    );
    expect(errorChunk?.errorText).toBeTruthy();
    expect(readModelToolResultText(model)).toBe(errorChunk?.errorText);
    expect(warnings.join("")).not.toContain(MISMATCH_WARNING);
  });
});
