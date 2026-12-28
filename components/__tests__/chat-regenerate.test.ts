import { Chat } from "@ai-sdk/react";
import type { ChatTransport } from "ai";
import { describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import { regenerateLiveTail } from "../chat-regenerate";
import {
  discardStaleAnswers,
  NO_REMOVED_ANSWERS,
  noteRemoved,
} from "../chat-turn-state";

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
  let removed = NO_REMOVED_ANSWERS;
  const noteRemovedAnswers = vi.fn(
    (answerIds: string[], questionId?: string) => {
      removed = noteRemoved(removed, questionId ?? null, answerIds);
    }
  );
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

  return {
    sent,
    setMessages,
    regenerate,
    noteRemovedAnswers,
    onReplace,
    getRemovedIds: () => removed.answerIds,
  };
};

describe("regenerateLiveTail", () => {
  it("sends the question when it has two stored answers", async () => {
    const chat = setup(["u1", "a1", "a1b"]);

    await chat.regenerate();

    expect(chat.sent).toEqual([["u1"]]);
    expect(chat.noteRemovedAnswers).toHaveBeenCalledWith(["a1", "a1b"], "u1");
    expect(chat.onReplace).toHaveBeenCalledWith("u1");
  });

  it("reads the list the message editor has just cut", async () => {
    const chat = setup(["u1", "a1", "u2", "a2"]);
    chat.setMessages((messages) => messages.slice(0, 1));

    await chat.regenerate();

    expect(chat.sent).toEqual([["u1"]]);
    expect(chat.noteRemovedAnswers).toHaveBeenCalledWith([], "u1");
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

describe("a retry after a failed regenerate", () => {
  const finishedWith = (id: string) => ({
    kind: "state" as const,
    state: "finished" as const,
    appended: [build(id)],
  });

  it("still takes the old answer for pending", async () => {
    const chat = setup(["u1", "a1"]);
    await chat.regenerate();

    await chat.regenerate();

    expect(
      discardStaleAnswers(finishedWith("a1"), chat.getRemovedIds())
    ).toMatchObject({ state: "pending" });
  });

  it("adds the partial answer of the failed try", async () => {
    const chat = setup(["u1", "a1"]);
    await chat.regenerate();
    chat.setMessages((messages) => [...messages, build("a-partial")]);

    await chat.regenerate();

    expect(chat.getRemovedIds()).toEqual(["a1", "a-partial"]);
  });

  it("does not pass the noted answers on to another question", async () => {
    const chat = setup(["u1", "a1"]);
    await chat.regenerate();
    chat.setMessages([build("u1"), build("u2"), build("a2")]);

    await chat.regenerate();

    expect(chat.getRemovedIds()).toEqual(["a2"]);
  });
});
