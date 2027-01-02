import { describe, expect, it } from "vitest";

import {
  canShowAnswerChats,
  getAnswerChats,
} from "@/lib/messages/answer-chats";
import { formatChatDate } from "@/lib/messages/format-chat-date";
import { hasPrivateToolData } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";

const read = (
  output: Record<string, unknown> | undefined,
  state = "output-available"
): ChatMessage["parts"][number] =>
  ({
    type: "tool-readChat",
    toolCallId: "c",
    state,
    input: {},
    output,
  }) as unknown as ChatMessage["parts"][number];

const page = (chatId: string, title: string, scope = "account") => ({
  scope,
  chatId,
  title,
  lastMessageAt: "2027-01-09T10:00:00Z",
  page: 1,
  pageCount: 1,
  text: "text",
});

describe("the past chats an answer read", () => {
  it("names each once, in the order of reading, with the newest data", () => {
    const { chats, scope } = getAnswerChats([
      read(page("a", "Old")),
      read(page("b", "Second")),
      read(page("a", "New")),
    ]);

    expect(chats.map(({ chatId, title }) => [chatId, title])).toEqual([
      ["a", "New"],
      ["b", "Second"],
    ]);
    expect(scope).toBe("account");
  });

  it("keeps a deleted chat without its title", () => {
    const { chats } = getAnswerChats([
      read({
        scope: "account",
        chatId: "a",
        lastMessageAt: null,
        isDeleted: true,
      }),
    ]);

    expect(chats).toEqual([
      { chatId: "a", title: null, lastMessageAt: null, isDeleted: true },
    ]);
  });

  it("leaves out refused, failed and unfinished reads and searches", () => {
    const { chats } = getAnswerChats([
      read({ scope: "account", error: "x", refusalReason: "balance" }),
      read({ scope: "account", error: "x", pageCount: 2 }),
      read(undefined, "input-available"),
      {
        type: "tool-searchChats",
        toolCallId: "s",
        state: "output-available",
        input: {},
        output: { scope: "account", chats: [{ id: "a", title: "Found" }] },
      } as unknown as ChatMessage["parts"][number],
    ]);

    expect(chats).toEqual([]);
  });

  it("knows a project's chats by the output", () => {
    expect(getAnswerChats([read(page("a", "A", "project"))]).scope).toBe(
      "project"
    );
  });

  it("holds private data once a chat was read, which blocks outside images", () => {
    const messages = [{ parts: [read(page("a", "A"))] }] as ChatMessage[];

    expect(hasPrivateToolData(messages)).toBe(true);
  });
});

describe("where the list of chats is shown", () => {
  const place = {
    isAssistant: true,
    isLoading: false,
    isBusy: false,
    isNewestMessage: true,
    isAnswerLost: false,
  };

  it.each([
    ["a finished answer", {}, true],
    ["an answer being written", { isLoading: true }, false],
    ["a half-written answer being recovered", { isBusy: true }, false],
    [
      "history during a recovery",
      { isBusy: true, isNewestMessage: false },
      true,
    ],
    ["an answer the app gave up on", { isAnswerLost: true }, false],
    ["a message of the user", { isAssistant: false }, false],
  ])("%s", (_name, change, expected) => {
    expect(canShowAnswerChats({ ...place, ...change })).toBe(expected);
  });
});

describe("the date of a past chat", () => {
  const now = new Date("2027-01-18T12:00:00Z");

  it("has no year within this one", () => {
    expect(formatChatDate("2027-01-09T10:00:00Z", now)).toBe("9\u00a0января");
  });

  it("has the year of another one, in Moscow time", () => {
    expect(formatChatDate("2026-12-31T20:00:00Z", now)).toBe(
      "31\u00a0декабря\u00a02026"
    );
    expect(formatChatDate("2026-12-31T22:00:00Z", now)).toBe("1\u00a0января");
  });
});
