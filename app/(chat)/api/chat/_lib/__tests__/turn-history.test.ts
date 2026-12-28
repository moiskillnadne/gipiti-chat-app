import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/lib/types";

import {
  buildTurnHistory,
  DOUBLE_ANSWERS_KEPT_BEFORE,
  findReplacedAnswerIds,
} from "../turn-history";

const build = (id: string): ChatMessage => ({
  id,
  role: id.startsWith("u") ? "user" : "assistant",
  parts: [{ type: "text", text: id }],
});

const idsOf = (messages: ChatMessage[]): string[] =>
  messages.map(({ id }) => id);

const HOUR_MS = 60 * 60 * 1000;
const beforeFix = new Date(DOUBLE_ANSWERS_KEPT_BEFORE.getTime() - HOUR_MS);
const afterFix = new Date(DOUBLE_ANSWERS_KEPT_BEFORE.getTime() + HOUR_MS);

const stored = (id: string, createdAt = afterFix) => ({
  ...build(id),
  createdAt,
});

const turn = (
  storedIds: string[],
  messageId: string,
  isResend: boolean
): { history: string[]; replaced: string[] } => {
  const rows = storedIds.map((id) => stored(id));
  return {
    history: idsOf(buildTurnHistory(rows, build(messageId), isResend)),
    replaced: findReplacedAnswerIds(rows, messageId, isResend),
  };
};

describe("the history of a turn", () => {
  it("holds the question once and no old answer on a regenerate", () => {
    expect(turn(["u1", "a1", "u2", "a2"], "u2", true)).toEqual({
      history: ["u1", "a1", "u2"],
      replaced: ["a2"],
    });
  });

  it("takes every stored message for a new one and replaces nothing", () => {
    expect(turn(["u1", "a1"], "u2", false)).toEqual({
      history: ["u1", "a1", "u2"],
      replaced: [],
    });
  });

  it("holds a new message once when the read already has its row", () => {
    expect(turn(["u1", "a1", "u2"], "u2", false).history).toEqual([
      "u1",
      "a1",
      "u2",
    ]);
  });

  it("leaves the double answers of an old chat in the history of a new turn", () => {
    expect(turn(["u1", "a1", "a1b"], "u2", false)).toEqual({
      history: ["u1", "a1", "a1b", "u2"],
      replaced: [],
    });
  });

  it("removes nothing when a later question follows the re-sent one", () => {
    expect(turn(["u1", "a1", "u2", "a2"], "u1", true)).toEqual({
      history: ["u1"],
      replaced: [],
    });
  });

  it("replaces nothing when the question has no answer yet", () => {
    expect(turn(["u1"], "u1", true)).toEqual({
      history: ["u1"],
      replaced: [],
    });
  });
});

describe("the answers a regenerate may remove", () => {
  const replaced = (...answers: ReturnType<typeof stored>[]): string[] =>
    findReplacedAnswerIds([stored("u1", beforeFix), ...answers], "u1", true);

  it("replaces a single answer from before the fix", () => {
    expect(replaced(stored("a1", beforeFix))).toEqual(["a1"]);
  });

  it("keeps the doubled answers from before the fix", () => {
    expect(replaced(stored("a1", beforeFix), stored("a1b", beforeFix))).toEqual(
      []
    );
  });

  it("replaces only the newer answers beside old doubles", () => {
    expect(
      replaced(
        stored("a1", beforeFix),
        stored("a1b", beforeFix),
        stored("a1c", afterFix)
      )
    ).toEqual(["a1c"]);
  });

  it("replaces the leftovers of a failed regenerate made after the fix", () => {
    expect(replaced(stored("a1", beforeFix), stored("a1b"))).toEqual([
      "a1",
      "a1b",
    ]);
  });

  it("keeps an answer with a confirmation card", () => {
    const card = {
      ...stored("a1"),
      parts: [
        {
          type: "tool-callIntegrationTool",
          state: "output-available",
          output: { actionId: "action-1" },
        },
      ] as ChatMessage["parts"],
    };

    expect(replaced(card, stored("a1b"))).toEqual(["a1b"]);
  });
});
