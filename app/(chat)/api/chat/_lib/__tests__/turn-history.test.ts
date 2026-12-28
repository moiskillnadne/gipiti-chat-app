import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/lib/types";

import { buildTurnHistory, findReplacedAnswerIds } from "../turn-history";

const build = (id: string): ChatMessage => ({
  id,
  role: id.startsWith("u") ? "user" : "assistant",
  parts: [{ type: "text", text: id }],
});

const idsOf = (messages: ChatMessage[]): string[] =>
  messages.map(({ id }) => id);

const turn = (
  storedIds: string[],
  messageId: string,
  isResend: boolean
): { history: string[]; replaced: string[] } => {
  const stored = storedIds.map(build);
  return {
    history: idsOf(buildTurnHistory(stored, build(messageId), isResend)),
    replaced: findReplacedAnswerIds(stored, messageId, isResend),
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

  it("replaces all the answers that follow a regenerated question", () => {
    expect(turn(["u1", "a1", "a1b"], "u1", true)).toEqual({
      history: ["u1"],
      replaced: ["a1", "a1b"],
    });
  });

  it("drops later turns when a re-send is not the last user message", () => {
    expect(turn(["u1", "a1", "u2", "a2"], "u1", true)).toEqual({
      history: ["u1"],
      replaced: ["a1"],
    });
  });

  it("replaces nothing when the question has no answer yet", () => {
    expect(turn(["u1"], "u1", true)).toEqual({
      history: ["u1"],
      replaced: [],
    });
  });
});
