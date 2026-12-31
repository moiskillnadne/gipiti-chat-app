import { Chat } from "@ai-sdk/react";
import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";

import {
  ChatTransport,
  createStartFirstTransform,
} from "@/components/chat-transport";
import type { ChatMessage } from "@/lib/types";

const MESSAGE_ID = "server-message";
const MODEL_ID = "deepseek-v4.1-flash-1214";

const modelIdChunk = { type: "data-modelId", data: MODEL_ID } as const;
const turnIdChunk = {
  type: "data-turnId",
  data: "turn-1",
  transient: true,
} as const;
const startChunk = { type: "start", messageId: MESSAGE_ID } as const;
const answerChunks: UIMessageChunk[] = [
  { type: "start-step" },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "Ответ" },
  { type: "text-end", id: "t1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

const userMessage: ChatMessage = {
  id: "user-message",
  role: "user",
  parts: [{ type: "text", text: "вопрос" }],
};

/** Opens a chat on an unanswered question and resumes into `chunks`. */
const resumeInto = async (
  chunks: readonly UIMessageChunk[]
): Promise<ChatMessage[]> => {
  const body = `${chunks
    .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
    .join("")}data: [DONE]\n\n`;
  const chat = new Chat<ChatMessage>({
    id: "chat-1",
    messages: [userMessage],
    generateId: () => "made-up-by-the-browser",
    transport: new ChatTransport({
      api: "/api/chat",
      fetch: () =>
        Promise.resolve(
          new Response(body, {
            headers: { "content-type": "text/event-stream" },
          })
        ),
    }),
  });

  await chat.resumeStream();

  return chat.messages.filter((message) => message.role === "assistant");
};

const reorder = async (
  chunks: readonly UIMessageChunk[]
): Promise<UIMessageChunk[]> => {
  const source = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  const result: UIMessageChunk[] = [];
  const reader = source.pipeThrough(createStartFirstTransform()).getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    result.push(next.value);
  }
  return result;
};

describe("resuming a turn whose stream names the model before `start`", () => {
  it("shows one answer, with the server's id and its model", async () => {
    const answers = await resumeInto([
      modelIdChunk,
      turnIdChunk,
      startChunk,
      ...answerChunks,
    ]);

    expect(answers.map((answer) => answer.id)).toEqual([MESSAGE_ID]);
    expect(answers[0].parts).toContainEqual(modelIdChunk);
    expect(answers[0].parts).toContainEqual(
      expect.objectContaining({ type: "text", text: "Ответ" })
    );
  });

  it("shows one answer for a media turn, which has no `start`", async () => {
    const file = {
      type: "file",
      url: "https://files.example/a.png",
      mediaType: "image/png",
    } as const;

    const answers = await resumeInto([modelIdChunk, turnIdChunk, file]);

    expect(answers).toHaveLength(1);
    expect(answers[0].parts).toEqual([
      modelIdChunk,
      expect.objectContaining({ type: "file", url: file.url }),
    ]);
  });
});

describe("createStartFirstTransform", () => {
  it("lets transient parts through at once, so Stop knows its turn", async () => {
    const keepAlive = {
      type: "data-keepalive",
      data: 1,
      transient: true,
    } as const;

    const result = await reorder([
      modelIdChunk,
      turnIdChunk,
      keepAlive,
      startChunk,
    ]);

    expect(result).toEqual([turnIdChunk, keepAlive, startChunk, modelIdChunk]);
  });

  it("keeps the order when another part comes before any `start`", async () => {
    const usage = { type: "data-usage", data: {} } as const;

    expect(await reorder([modelIdChunk, usage, startChunk])).toEqual([
      modelIdChunk,
      usage,
      startChunk,
    ]);
  });

  it("gives back what it holds when the stream ends", async () => {
    expect(await reorder([modelIdChunk])).toEqual([modelIdChunk]);
  });
});
