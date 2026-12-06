import { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { DefaultChatTransport } from "ai";
import { describe, expect, it, vi } from "vitest";

import { withStreamLiveness } from "@/components/chat-stream-liveness";

const encoder = new TextEncoder();
const MESSAGE_ID = "m1";

type FetchFunction = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

const frame = (chunk: unknown): string => `data: ${JSON.stringify(chunk)}\n\n`;

const startFrames = [
  { type: "start", messageId: MESSAGE_ID },
  { type: "start-step" },
  { type: "text-start", id: "t1" },
];

const sseHeaders = {
  "content-type": "text/event-stream",
  "x-vercel-ai-ui-message-stream": "v1",
};

/** The POST streams "Hello" and then dies like a cut connection in Chrome. */
const createCutResponse = (): Response => {
  const frames = [
    ...startFrames,
    { type: "text-delta", id: "t1", delta: "Hello" },
  ].map(frame);
  let nextIndex = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (nextIndex < frames.length) {
        controller.enqueue(encoder.encode(frames[nextIndex]));
        nextIndex += 1;
        return;
      }
      controller.error(new TypeError("network error"));
    },
  });
  return new Response(body, { status: 200, headers: sseHeaders });
};

/** The GET replays the whole turn from the start with the same message id. */
const createReplayResponse = (): Response => {
  const text = [
    ...startFrames,
    { type: "text-delta", id: "t1", delta: "Hello world" },
    { type: "text-end", id: "t1" },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ]
    .map(frame)
    .join("");
  return new Response(`${text}data: [DONE]\n\n`, {
    status: 200,
    headers: sseHeaders,
  });
};

const fakeFetch: FetchFunction = async (_input, init) =>
  init?.method === "GET" ? createReplayResponse() : createCutResponse();

const getAssistantTexts = (chat: Chat<UIMessage>): string[] =>
  chat.messages
    .filter((message) => message.role === "assistant")
    .map((message) =>
      message.parts
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("")
    );

/** Runs the app's flow: send, lose the body, drop the partial answer, resume. */
const runCutAndReplay = async (
  fetchFunction: FetchFunction
): Promise<{ chat: Chat<UIMessage>; onError: ReturnType<typeof vi.fn> }> => {
  const innerTransport = new DefaultChatTransport<UIMessage>({
    api: "/api/chat",
    fetch: fetchFunction,
  });
  // Mirrors `useChat`, which hands `Chat` a wrapper like this one. The wrapper
  // has no `resumeStreamIsReplay`, so the SDK never resets its remembered state.
  const wrapperTransport = {
    sendMessages: (
      options: Parameters<typeof innerTransport.sendMessages>[0]
    ) => innerTransport.sendMessages(options),
    reconnectToStream: (
      options: Parameters<typeof innerTransport.reconnectToStream>[0]
    ) => innerTransport.reconnectToStream(options),
  };
  const onError = vi.fn();
  let idCounter = 0;
  const chat = new Chat<UIMessage>({
    id: "chat-1",
    generateId: () => {
      idCounter += 1;
      return `generated-${idCounter}`;
    },
    transport: wrapperTransport,
    onError,
  });

  await chat.sendMessage({ text: "hi" });
  chat.messages = chat.messages.filter(
    (message) => message.role !== "assistant"
  );
  await chat.resumeStream();
  return { chat, onError };
};

describe("a replay after a cut body, with the real Chat class", () => {
  it("shows the answer once when the chat fetch hides the network wording", async () => {
    const { chat, onError } = await runCutAndReplay(
      withStreamLiveness(fakeFetch)
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(TypeError);
    expect(getAssistantTexts(chat)).toEqual(["Hello world"]);
  });

  it("tripwire: the SDK doubles the text when the cut says network error", async () => {
    // When the SDK stops doing this, this test fails and the neutral message in
    // `toNeutralReadError` can be reviewed.
    const { chat, onError } = await runCutAndReplay(fakeFetch);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(getAssistantTexts(chat)).toEqual(["HelloHello world"]);
  });
});
