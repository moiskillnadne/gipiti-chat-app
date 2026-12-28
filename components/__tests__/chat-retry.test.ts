import { describe, expect, it } from "vitest";

import {
  canRetryAnswer,
  getRetryDeleteFromId,
  isRetryStillValid,
  keepMessagesThrough,
} from "../chat-retry";

const user = (id: string) => ({ id, role: "user" });
const assistant = (id: string) => ({ id, role: "assistant" });

describe("getRetryDeleteFromId", () => {
  it("is the last user message when an assistant message follows", () => {
    expect(
      getRetryDeleteFromId([
        user("u1"),
        assistant("a1"),
        user("u2"),
        assistant("a2"),
      ])
    ).toBe("u2");
  });

  it("is the last user message when it is the last message", () => {
    expect(getRetryDeleteFromId([assistant("a0"), user("u1")])).toBe("u1");
  });

  it("is null when there is no user message", () => {
    expect(getRetryDeleteFromId([assistant("a0")])).toBeNull();
    expect(getRetryDeleteFromId([])).toBeNull();
  });
});

describe("keepMessagesThrough", () => {
  const messages = [user("u1"), assistant("a1"), user("u2"), assistant("a2")];

  it("keeps the message itself and drops what follows", () => {
    expect(keepMessagesThrough(messages, "u2")).toEqual(messages.slice(0, 3));
    expect(keepMessagesThrough(messages, "u1")).toEqual([messages[0]]);
  });

  it("keeps everything for an unknown id", () => {
    expect(keepMessagesThrough(messages, "missing")).toEqual(messages);
  });
});

describe("isRetryStillValid", () => {
  const before = { status: "error", lastMessageId: "a2" };

  it("is true while the chat is in the same failed state", () => {
    expect(isRetryStillValid(before, { ...before })).toBe(true);
  });

  it("is true for a chat that stays ready, with the same last message", () => {
    const readyBefore = { status: "ready", lastMessageId: "u2" };
    expect(isRetryStillValid(readyBefore, { ...readyBefore })).toBe(true);
  });

  it.each(["submitted", "streaming", "ready"])(
    "is false when the status became %s",
    (status) => {
      expect(isRetryStillValid(before, { ...before, status })).toBe(false);
    }
  );

  it("is false when a ready chat started a request", () => {
    const readyBefore = { status: "ready", lastMessageId: "u2" };
    expect(
      isRetryStillValid(readyBefore, { ...readyBefore, status: "streaming" })
    ).toBe(false);
  });

  it("is false when the last message changed", () => {
    expect(isRetryStillValid(before, { ...before, lastMessageId: "u3" })).toBe(
      false
    );
  });
});

describe("canRetryAnswer", () => {
  const text = { parts: [{ type: "text" as const, text: "hi" }] };
  const card = {
    parts: [
      {
        type: "tool-callIntegrationTool",
        state: "output-available",
        output: { actionId: "action-1" },
      },
    ],
  } as unknown as typeof text;

  it("offers a retry on the last answer only", () => {
    expect(canRetryAnswer(text, true)).toBe(true);
    expect(canRetryAnswer(text, false)).toBe(false);
  });

  it("offers none on an answer with a confirmation card", () => {
    expect(canRetryAnswer(card, true)).toBe(false);
  });
});
