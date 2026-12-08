import { Chat, useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { DefaultChatTransport } from "ai";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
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

type TransportWrapperKind = "mirrors-react-4" | "without-replay-flag";

/**
 * `useChat` (`@ai-sdk/react` 4.x) hands `Chat` a wrapper around the transport
 * that forwards `resumeStreamIsReplay` through a getter. The other kind drops
 * the flag, as the 3.x wrapper did, and exists only to show what the flag is for.
 */
const wrapTransport = (
  innerTransport: DefaultChatTransport<UIMessage>,
  kind: TransportWrapperKind
) => {
  const base = {
    sendMessages: (
      options: Parameters<typeof innerTransport.sendMessages>[0]
    ) => innerTransport.sendMessages(options),
    reconnectToStream: (
      options: Parameters<typeof innerTransport.reconnectToStream>[0]
    ) => innerTransport.reconnectToStream(options),
  };
  if (kind === "without-replay-flag") {
    return base;
  }
  return {
    ...base,
    get resumeStreamIsReplay() {
      return innerTransport.resumeStreamIsReplay;
    },
  };
};

/** Runs the app's flow: send, lose the body, drop the partial answer, resume. */
const runCutAndReplay = async (
  fetchFunction: FetchFunction,
  wrapperKind: TransportWrapperKind
): Promise<{ chat: Chat<UIMessage>; onError: ReturnType<typeof vi.fn> }> => {
  const innerTransport = new DefaultChatTransport<UIMessage>({
    api: "/api/chat",
    fetch: fetchFunction,
  });
  const onError = vi.fn();
  let idCounter = 0;
  const chat = new Chat<UIMessage>({
    id: "chat-1",
    generateId: () => {
      idCounter += 1;
      return `generated-${idCounter}`;
    },
    transport: wrapTransport(innerTransport, wrapperKind),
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
  it("shows the answer once with the chat fetch that hides the network wording", async () => {
    const { chat, onError } = await runCutAndReplay(
      withStreamLiveness(fakeFetch),
      "mirrors-react-4"
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(TypeError);
    expect(getAssistantTexts(chat)).toEqual(["Hello world"]);
  });

  it("shows the answer once with a raw fetch too: the SDK resets on the replay", async () => {
    const { chat, onError } = await runCutAndReplay(
      fakeFetch,
      "mirrors-react-4"
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(getAssistantTexts(chat)).toEqual(["Hello world"]);
  });

  it("doubles the text when the transport wrapper hides resumeStreamIsReplay", async () => {
    // Not the app's setup: it shows why the transport must keep the default
    // `resumeStreamIsReplay = true`. Without the flag the SDK continues the
    // remembered partial answer instead of replacing it.
    const { chat } = await runCutAndReplay(fakeFetch, "without-replay-flag");

    expect(getAssistantTexts(chat)).toEqual(["HelloHello world"]);
  });

  it("keeps the DefaultChatTransport default: a resumed stream is a replay", () => {
    expect(new DefaultChatTransport({}).resumeStreamIsReplay).toBe(true);
  });
});

type UseChatHelpers = ReturnType<typeof useChat<UIMessage>>;

const textOf = (message: UIMessage): string =>
  message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");

/**
 * Runs the real `useChat` of `@ai-sdk/react`. A server render is enough: the
 * hook builds its `Chat` (with its own transport wrapper) in `useMemo` during
 * render, and the helpers it returns stay bound to that `Chat` afterwards. The
 * hook's `messages` is only a render-time snapshot, so the final messages are
 * read from `onFinish`.
 */
const runCutAndReplayWithUseChat = async (
  fetchFunction: FetchFunction
): Promise<string[][]> => {
  const finishedMessageTexts: string[][] = [];
  const holder: { helpers?: UseChatHelpers } = {};
  let idCounter = 0;

  const Probe = () => {
    holder.helpers = useChat<UIMessage>({
      id: "chat-use-chat",
      generateId: () => {
        idCounter += 1;
        return `generated-${idCounter}`;
      },
      transport: new DefaultChatTransport<UIMessage>({
        api: "/api/chat",
        fetch: fetchFunction,
      }),
      onFinish: ({ messages }) => {
        finishedMessageTexts.push(
          messages.filter((message) => message.role === "assistant").map(textOf)
        );
      },
      onError: vi.fn(),
    });
    return null;
  };
  renderToString(createElement(Probe));

  const helpers = holder.helpers;
  if (!helpers) {
    throw new Error("useChat did not run");
  }
  await helpers.sendMessage({ text: "hi" });
  helpers.setMessages((messages) =>
    messages.filter((message) => message.role !== "assistant")
  );
  await helpers.resumeStream();
  return finishedMessageTexts;
};

describe("a replay after a cut body, with the real useChat", () => {
  it("shows the answer once with a raw fetch: useChat forwards resumeStreamIsReplay", async () => {
    const finishedMessageTexts = await runCutAndReplayWithUseChat(fakeFetch);

    expect(finishedMessageTexts.at(-1)).toEqual(["Hello world"]);
  });
});
