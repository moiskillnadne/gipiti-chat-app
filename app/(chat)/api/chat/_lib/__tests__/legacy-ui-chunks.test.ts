import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  adaptUiChunksForClients,
  FIELDS_UNKNOWN_TO_OLD_CLIENTS,
} from "../legacy-ui-chunks";
import { uiMessageChunkSchema6_0_343 } from "./fixtures/ui-message-chunk-schema-6-0-343";

type TestChunk = { type: string; [field: string]: unknown };

const GEMINI_METADATA = { google: { thoughtSignature: "sig" } };

/**
 * The keys the strict 6.0.73 client schema accepts for each tool chunk type
 * (`uiMessageChunkSchema` in `ai` 6.0.73, `ui-message-stream/ui-message-chunks.ts`).
 */
const KEYS_ACCEPTED_BY_OLD_CLIENT: Record<string, readonly string[]> = {
  "tool-input-start": [
    "type",
    "toolCallId",
    "toolName",
    "providerExecuted",
    "providerMetadata",
    "dynamic",
    "title",
  ],
  "tool-input-delta": ["type", "toolCallId", "inputTextDelta"],
  "tool-input-available": [
    "type",
    "toolCallId",
    "toolName",
    "input",
    "providerExecuted",
    "providerMetadata",
    "dynamic",
    "title",
  ],
  "tool-input-error": [
    "type",
    "toolCallId",
    "toolName",
    "input",
    "providerExecuted",
    "providerMetadata",
    "dynamic",
    "errorText",
    "title",
  ],
  "tool-approval-request": ["type", "approvalId", "toolCallId"],
  "tool-output-available": [
    "type",
    "toolCallId",
    "output",
    "providerExecuted",
    "dynamic",
    "preliminary",
  ],
  "tool-output-error": [
    "type",
    "toolCallId",
    "errorText",
    "providerExecuted",
    "dynamic",
  ],
};

const toStream = <Chunk>(chunks: Chunk[]): ReadableStream<Chunk> =>
  new ReadableStream<Chunk>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });

const readAll = async <Chunk>(
  stream: ReadableStream<Chunk>
): Promise<Chunk[]> => {
  const chunks: Chunk[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return chunks;
    }
    chunks.push(value);
  }
};

describe("adaptUiChunksForClients", () => {
  it.each(Object.entries(FIELDS_UNKNOWN_TO_OLD_CLIENTS))(
    "drops the new fields from a %s chunk and keeps the rest",
    async (chunkType, droppedFields) => {
      const keptFields = { toolCallId: "call-1", dynamic: false };
      const newFields = Object.fromEntries(
        droppedFields.map((field) => [field, { value: 1 }])
      );
      const chunk: TestChunk = { type: chunkType, ...keptFields, ...newFields };

      const [result] = await readAll(
        adaptUiChunksForClients(toStream([chunk]))
      );

      expect(result).toEqual({ type: chunkType, ...keptFields });
    }
  );

  it("passes a chunk with nothing to drop through as the same object", async () => {
    const plainToolChunk: TestChunk = {
      type: "tool-output-available",
      toolCallId: "call-1",
      output: "ok",
    };
    const textChunk: TestChunk = { type: "text-delta", id: "1", delta: "hi" };
    const dataChunk: TestChunk = {
      type: "data-usage",
      data: { toolMetadata: "kept" },
    };
    const unknownChunk: TestChunk = {
      type: "future-chunk",
      providerMetadata: GEMINI_METADATA,
    };
    const chunks = [plainToolChunk, textChunk, dataChunk, unknownChunk];

    const results = await readAll(adaptUiChunksForClients(toStream(chunks)));

    expect(results).toHaveLength(chunks.length);
    results.forEach((result, index) => {
      expect(result).toBe(chunks[index]);
    });
  });

  it("keeps text chunk provider metadata, which 6.0.73 already knows", async () => {
    const textChunk: TestChunk = {
      type: "text-start",
      id: "1",
      providerMetadata: GEMINI_METADATA,
    };

    const [result] = await readAll(
      adaptUiChunksForClients(toStream([textChunk]))
    );

    expect(result).toBe(textChunk);
  });
});

describe("a real streamText turn with a tool call that carries provider metadata", () => {
  const finishWith = (
    unified: "tool-calls" | "stop"
  ): LanguageModelV3StreamPart => ({
    type: "finish",
    finishReason: { unified, raw: unified },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    },
  });

  const startTurnStream = () => {
    let callCount = 0;
    const model = new MockLanguageModelV3({
      doStream: () => {
        callCount += 1;
        const parts: LanguageModelV3StreamPart[] =
          callCount === 1
            ? [
                { type: "stream-start", warnings: [] },
                {
                  type: "tool-call",
                  toolCallId: "call-1",
                  toolName: "lookup",
                  input: JSON.stringify({ query: "x" }),
                  providerMetadata: GEMINI_METADATA,
                },
                finishWith("tool-calls"),
              ]
            : [
                { type: "stream-start", warnings: [] },
                { type: "text-start", id: "1" },
                { type: "text-delta", id: "1", delta: "done" },
                { type: "text-end", id: "1" },
                finishWith("stop"),
              ];
        return Promise.resolve({
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              for (const part of parts) {
                controller.enqueue(part);
              }
              controller.close();
            },
          }),
        });
      },
    });

    const result = streamText({
      model,
      prompt: "hi",
      tools: {
        lookup: tool({
          inputSchema: z.object({ query: z.string() }),
          execute: async () => "found",
        }),
      },
      stopWhen: stepCountIs(3),
    });
    return result.toUIMessageStream<never>() as unknown as ReadableStream<TestChunk>;
  };

  it("emits providerMetadata on the tool result without the filter", async () => {
    const chunks = await readAll(startTurnStream());

    const toolResult = chunks.find(
      (chunk) => chunk.type === "tool-output-available"
    );
    expect(toolResult?.providerMetadata).toEqual(GEMINI_METADATA);
  });

  it("emits only keys the 6.0.73 client accepts on every tool chunk with the filter", async () => {
    const chunks = await readAll(adaptUiChunksForClients(startTurnStream()));

    const toolChunks = chunks.filter((chunk) => chunk.type.startsWith("tool-"));
    expect(toolChunks.map((chunk) => chunk.type)).toContain(
      "tool-output-available"
    );
    for (const chunk of toolChunks) {
      const acceptedKeys = KEYS_ACCEPTED_BY_OLD_CLIENT[chunk.type] ?? [];
      const unknownKeys = Object.keys(chunk).filter(
        (key) => !acceptedKeys.includes(key)
      );
      expect(unknownKeys, chunk.type).toEqual([]);
    }
  });
});

describe("chunks that only `ai` 7.1.1 sends", () => {
  it("rewrites a reasoning-file chunk to the file chunk SDK 6 sent", async () => {
    const chunk: TestChunk = {
      type: "reasoning-file",
      url: "data:image/png;base64,aGk=",
      mediaType: "image/png",
      providerMetadata: GEMINI_METADATA,
    };

    const [result] = await readAll(adaptUiChunksForClients(toStream([chunk])));

    expect(result).toEqual({
      type: "file",
      url: "data:image/png;base64,aGk=",
      mediaType: "image/png",
      providerMetadata: GEMINI_METADATA,
    });
  });

  it("drops a custom chunk and keeps its neighbours", async () => {
    const before: TestChunk = { type: "text-delta", id: "1", delta: "a" };
    const custom: TestChunk = { type: "custom", kind: "openai.compaction" };
    const after: TestChunk = { type: "text-delta", id: "1", delta: "b" };

    const results = await readAll(
      adaptUiChunksForClients(toStream([before, custom, after]))
    );

    expect(results).toEqual([before, after]);
  });

  it("turns finishReason interrupted into other", async () => {
    const chunk: TestChunk = {
      type: "finish",
      finishReason: "interrupted",
      messageMetadata: { a: 1 },
    };

    const [result] = await readAll(adaptUiChunksForClients(toStream([chunk])));

    expect(result).toEqual({
      type: "finish",
      finishReason: "other",
      messageMetadata: { a: 1 },
    });
  });

  it("passes a finish chunk with a known reason through as the same object", async () => {
    const chunk: TestChunk = { type: "finish", finishReason: "stop" };

    const [result] = await readAll(adaptUiChunksForClients(toStream([chunk])));

    expect(result).toBe(chunk);
  });

  it("removes citations from text-end and reason / isAutomatic from an approval request", async () => {
    const textEnd: TestChunk = { type: "text-end", id: "1", citations: [] };
    const approval: TestChunk = {
      type: "tool-approval-request",
      approvalId: "a",
      toolCallId: "c",
      reason: "r",
      isAutomatic: true,
    };

    const results = await readAll(
      adaptUiChunksForClients(toStream([textEnd, approval]))
    );

    expect(results).toEqual([
      { type: "text-end", id: "1" },
      { type: "tool-approval-request", approvalId: "a", toolCallId: "c" },
    ]);
  });
});

describe("the 6.0.343 client schema", () => {
  const sequenceOf7x1x1: TestChunk[] = [
    { type: "start", messageId: "m1" },
    { type: "start-step" },
    { type: "reasoning-start", id: "r1" },
    { type: "reasoning-delta", id: "r1", delta: "thinking" },
    { type: "reasoning-end", id: "r1" },
    {
      type: "reasoning-file",
      url: "data:image/png;base64,aGk=",
      mediaType: "image/png",
    },
    { type: "custom", kind: "openai.compaction" },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: "Hello" },
    { type: "text-end", id: "t1", citations: [] },
    {
      type: "tool-input-start",
      toolCallId: "c1",
      toolName: "lookup",
      toolMetadata: { a: 1 },
    },
    {
      type: "tool-output-available",
      toolCallId: "c1",
      output: "ok",
      providerMetadata: GEMINI_METADATA,
    },
    { type: "finish-step" },
    { type: "finish", finishReason: "interrupted" },
  ];

  const failingTypes = (chunks: TestChunk[]): string[] =>
    chunks
      .filter((chunk) => !uiMessageChunkSchema6_0_343.safeParse(chunk).success)
      .map((chunk) => chunk.type);

  it("rejects the 7.1.1 sequence as it is (so the filter is needed)", () => {
    expect(failingTypes(sequenceOf7x1x1)).toEqual([
      "reasoning-file",
      "custom",
      "finish",
    ]);
  });

  it("parses every chunk of the sequence once it went through the filter", async () => {
    const adapted = await readAll(
      adaptUiChunksForClients(toStream(sequenceOf7x1x1))
    );

    expect(failingTypes(adapted)).toEqual([]);
    expect(adapted.map((chunk) => chunk.type)).not.toContain("custom");
    expect(adapted.map((chunk) => chunk.type)).not.toContain("reasoning-file");
  });
});
