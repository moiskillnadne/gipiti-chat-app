import { Chat } from "@ai-sdk/react";
import type { ChatTransport } from "ai";
import { describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import { regenerateLiveTail } from "../chat-regenerate";

const build = (id: string): ChatMessage => ({
  id,
  role: id.startsWith("u") ? "user" : "assistant",
  parts: [{ type: "text", text: id }],
});

/** The SDK's own chat, with a transport that records what each request holds. */
const setup = (ids: string[]) => {
  const sent: string[][] = [];
  const transport: ChatTransport<ChatMessage> = {
    sendMessages: ({ messages }) => {
      sent.push(messages.map(({ id }) => id));
      return Promise.resolve(
        new ReadableStream({ start: (controller) => controller.close() })
      );
    },
    reconnectToStream: () => Promise.resolve(null),
  };
  const chat = new Chat<ChatMessage>({ messages: ids.map(build), transport });
  const noteRemovedAnswers = vi.fn<(answerIds: string[]) => void>();
  const onReplace = vi.fn<(questionId: string) => void>();
  const setMessages = (
    next: ChatMessage[] | ((messages: ChatMessage[]) => ChatMessage[])
  ): void => {
    chat.messages = typeof next === "function" ? next(chat.messages) : next;
  };
  const regenerate = (messageId?: string): Promise<void> =>
    regenerateLiveTail({
      setMessages,
      regenerate: chat.regenerate,
      options: messageId ? { messageId } : undefined,
      noteRemovedAnswers,
      onReplace,
    });

  return { sent, setMessages, regenerate, noteRemovedAnswers, onReplace };
};

describe("regenerateLiveTail", () => {
  it("sends the question when it has two stored answers", async () => {
    const chat = setup(["u1", "a1", "a1b"]);

    await chat.regenerate();

    expect(chat.sent).toEqual([["u1"]]);
    expect(chat.noteRemovedAnswers).toHaveBeenCalledWith(["a1", "a1b"]);
    expect(chat.onReplace).toHaveBeenCalledWith("u1");
  });

  it("reads the list the message editor has just cut", async () => {
    const chat = setup(["u1", "a1", "u2", "a2"]);
    chat.setMessages((messages) => messages.slice(0, 1));

    await chat.regenerate();

    expect(chat.sent).toEqual([["u1"]]);
    expect(chat.noteRemovedAnswers).toHaveBeenCalledWith([]);
    expect(chat.onReplace).not.toHaveBeenCalled();
  });

  it("sends again after the error row trimmed a failed regenerate", async () => {
    const chat = setup(["u1", "a1"]);
    await chat.regenerate();

    await chat.regenerate();

    expect(chat.sent).toEqual([["u1"], ["u1"]]);
    expect(chat.onReplace).toHaveBeenCalledTimes(1);
  });

  it("keeps the message a caller names", async () => {
    const chat = setup(["u1", "a1", "u2", "a2"]);

    await chat.regenerate("a1");

    expect(chat.sent).toEqual([["u1"]]);
  });
});
