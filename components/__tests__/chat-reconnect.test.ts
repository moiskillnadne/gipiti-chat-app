import { describe, expect, it } from "vitest";

import { TURN_MAY_RUN_FOR_MS } from "@/app/(chat)/api/chat/_lib/resume-state";
import { RECONNECT_DEADLINE_MS } from "@/lib/chat/turn-time-limit";
import type { ChatMessage } from "@/lib/types";

import {
  decideReconnect,
  decideTurnSettlement,
  describeLoopOutcome,
  describeTurnEnd,
  evaluateReplay,
  type LoopOutcome,
  NO_TURN_END_MARKS,
  type ReconnectCheckInput,
  type ReplayOutcome,
} from "../chat-reconnect";
import {
  getTurnAnchorId,
  mergeAppendedMessages,
  parseAppendedMessage,
  pickRicherTail,
  restoreDroppedTail,
  splitTurnTail,
} from "../chat-reconnect-messages";

const buildMessage = (
  id: string,
  role: ChatMessage["role"],
  text = ""
): ChatMessage => ({
  id,
  role,
  parts: [{ type: "text", text }],
  metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
});

const withParts = (
  message: ChatMessage,
  parts: ChatMessage["parts"]
): ChatMessage => ({ ...message, parts });

const mediaCard = (status: "generating" | "done" | "error" | "stopped") =>
  ({
    type: "data-mediaGeneration",
    id: "doc-1",
    data: {
      documentId: "doc-1",
      mediaType: "image",
      status,
      prompt: "кот",
      modelId: "image-model",
    },
  }) as ChatMessage["parts"][number];

const interruptedMark = {
  type: "data-interrupted",
  data: { reason: "time_limit" },
} as ChatMessage["parts"][number];

describe("decideReconnect", () => {
  const cutStream: ReconnectCheckInput = {
    errorKind: null,
    isAbort: false,
    finishReason: undefined,
    turnEnd: NO_TURN_END_MARKS,
  };
  const decide = (overrides: Partial<ReconnectCheckInput>) =>
    decideReconnect({ ...cutStream, ...overrides });

  describe("after an error", () => {
    it("reconnects to a lost connection", () => {
      expect(decide({ errorKind: "connection_lost" })).toBe(true);
    });

    it.each([
      "quota",
      "chat_sdk",
      "network",
      "http",
      "stream",
      "unknown",
    ] as const)("does not reconnect after %s", (errorKind) => {
      expect(decide({ errorKind })).toBe(false);
    });
  });

  describe("after a clean end of the body", () => {
    it("reconnects when the stream ended without a finish", () => {
      expect(decide({})).toBe(true);
    });

    it("does not reconnect after a finish chunk", () => {
      expect(decide({ finishReason: "stop" })).toBe(false);
      expect(decide({ finishReason: "error" })).toBe(false);
    });

    it("does not reconnect to a stopped or time-limited turn", () => {
      expect(
        decide({ turnEnd: { ...NO_TURN_END_MARKS, isInterrupted: true } })
      ).toBe(false);
    });

    it("does not reconnect after a media turn that reached a terminal card", () => {
      expect(
        decide({
          turnEnd: {
            isInterrupted: false,
            hasMediaCard: true,
            hasOpenMediaCard: false,
          },
        })
      ).toBe(false);
    });

    it("reconnects to a media turn cut while its card was generating", () => {
      expect(
        decide({
          turnEnd: {
            isInterrupted: false,
            hasMediaCard: true,
            hasOpenMediaCard: true,
          },
        })
      ).toBe(true);
    });
  });

  it("never reconnects after a user Stop, whatever else is true", () => {
    expect(decide({ isAbort: true })).toBe(false);
    expect(decide({ isAbort: true, errorKind: "connection_lost" })).toBe(false);
  });
});

describe("describeTurnEnd", () => {
  const assistant = buildMessage("a1", "assistant", "текст");

  it("reads the interrupted mark", () => {
    expect(
      describeTurnEnd(
        withParts(assistant, [...assistant.parts, interruptedMark])
      )
    ).toEqual({
      isInterrupted: true,
      hasMediaCard: false,
      hasOpenMediaCard: false,
    });
  });

  it("tells a finished media card from one still generating", () => {
    expect(describeTurnEnd(withParts(assistant, [mediaCard("done")]))).toEqual({
      isInterrupted: false,
      hasMediaCard: true,
      hasOpenMediaCard: false,
    });
    expect(
      describeTurnEnd(withParts(assistant, [mediaCard("generating")]))
    ).toMatchObject({ hasMediaCard: true, hasOpenMediaCard: true });
  });

  it("finds nothing in a plain text message", () => {
    expect(describeTurnEnd(assistant)).toEqual(NO_TURN_END_MARKS);
  });
});

describe("evaluateReplay", () => {
  const cut: ReplayOutcome = {
    errorKind: null,
    isAbort: false,
    finishReason: undefined,
    turnEnd: NO_TURN_END_MARKS,
    sawTurnState: false,
  };
  const evaluate = (overrides: Partial<ReplayOutcome>) =>
    evaluateReplay({ ...cut, ...overrides });

  it("is aborted when the user stopped it", () => {
    expect(evaluate({ isAbort: true, errorKind: "network" })).toBe("aborted");
  });

  it("is answered by a replay that finished", () => {
    expect(evaluate({ finishReason: "stop" })).toBe("answered");
  });

  it("is answered by a replay of a stopped turn", () => {
    expect(
      evaluate({ turnEnd: { ...NO_TURN_END_MARKS, isInterrupted: true } })
    ).toBe("answered");
  });

  it("is answered by a media turn on a terminal card", () => {
    expect(
      evaluate({
        turnEnd: {
          isInterrupted: false,
          hasMediaCard: true,
          hasOpenMediaCard: false,
        },
      })
    ).toBe("answered");
  });

  it("is lost when the replay was cut again or empty", () => {
    expect(evaluate({})).toBe("lost");
  });

  it("is lost when the server answered a turn state instead of a stream", () => {
    expect(evaluate({ sawTurnState: true, finishReason: "stop" })).toBe("lost");
  });

  it.each([
    "network",
    "connection_lost",
    "http",
    "chat_sdk",
    "unknown",
  ] as const)("is lost after %s", (errorKind) => {
    expect(evaluate({ errorKind })).toBe("lost");
  });

  it("is a stream error when the server-side turn failed", () => {
    expect(evaluate({ errorKind: "stream" })).toBe("stream_error");
  });
});

describe("describeLoopOutcome", () => {
  const outcomes: LoopOutcome[] = [
    "answered_finished",
    "answered_replay",
    "abandoned",
    "send_not_stored",
    "given_up",
    "outdated",
    "refused",
    "refused_unauthorized",
    "stopped_unknown_turn",
    "stopped",
    "cancelled",
    "stream_error",
    "unmounted",
  ];

  it("offers the retry row only for an abandoned turn", () => {
    const rows = outcomes.filter(
      (outcome) => describeLoopOutcome(outcome, "mount").row === "no_answer"
    );
    expect(rows).toEqual(["abandoned"]);
  });

  it("shows the matching text for a refused probe, with no retry", () => {
    expect(describeLoopOutcome("refused_unauthorized", "mount")).toMatchObject({
      row: "unauthorized",
      shouldTakeSendBack: false,
    });
    expect(describeLoopOutcome("refused", "lost_turn").row).toBe("http");
  });

  it("says the connection was lost when Stop could not name a turn", () => {
    expect(describeLoopOutcome("stopped_unknown_turn", "mount").row).toBe(
      "connection_lost"
    );
  });

  it("says the chat moved on, without a retry, when the anchor is outdated", () => {
    expect(describeLoopOutcome("outdated", "mount").row).toBe("outdated");
    expect(
      describeLoopOutcome("outdated", "lost_turn").shouldTakeSendBack
    ).toBe(false);
  });

  it("shows the connection row when the deadline passed", () => {
    expect(describeLoopOutcome("given_up", "lost_turn").row).toBe(
      "connection_lost"
    );
  });

  it("says the state is unknown when a check is stopped, and says nothing otherwise", () => {
    expect(describeLoopOutcome("stopped", "send_check").row).toBe(
      "connection_lost"
    );
    expect(describeLoopOutcome("stopped", "lost_turn").row).toBeNull();
  });

  it("takes the send back only when the server never stored it", () => {
    const takenBack = outcomes.filter(
      (outcome) => describeLoopOutcome(outcome, "send_check").shouldTakeSendBack
    );
    expect(takenBack).toEqual(["send_not_stored"]);
  });

  it("refreshes history and balance after everything except unmount", () => {
    for (const outcome of outcomes) {
      expect(describeLoopOutcome(outcome, "lost_turn").shouldSettleTurn).toBe(
        outcome !== "unmounted"
      );
    }
  });
});

describe("decideTurnSettlement", () => {
  it("leaves the end of the turn to the loop while one holds it", () => {
    expect(
      decideTurnSettlement({ isLoopActive: true, wasFirstSendUndone: false })
    ).toEqual({ action: "skip" });
  });

  it("finishes at once when no loop holds the turn", () => {
    expect(
      decideTurnSettlement({ isLoopActive: false, wasFirstSendUndone: true })
    ).toEqual({ action: "finish", isChatNewAgain: true });
    expect(
      decideTurnSettlement({ isLoopActive: false, wasFirstSendUndone: false })
    ).toEqual({ action: "finish", isChatNewAgain: false });
  });
});

describe("the turn's partial answer", () => {
  const first = buildMessage("u1", "user", "вопрос");
  const answer1 = buildMessage("a1", "assistant", "ответ");
  const second = buildMessage("u2", "user", "ещё вопрос");
  const partial = buildMessage("a2", "assistant", "начало отве");

  it("takes the last user message as the anchor", () => {
    expect(getTurnAnchorId([first, answer1, second, partial])).toBe("u2");
    expect(getTurnAnchorId([answer1])).toBeNull();
    expect(getTurnAnchorId([])).toBeNull();
  });

  it("drops only what follows the last user message", () => {
    const { kept, tail } = splitTurnTail([first, answer1, second, partial]);
    expect(kept.map((message) => message.id)).toEqual(["u1", "a1", "u2"]);
    expect(tail.map((message) => message.id)).toEqual(["a2"]);
  });

  it("drops several assistant messages of the turn", () => {
    const { tail } = splitTurnTail([first, answer1, partial]);
    expect(tail.map((message) => message.id)).toEqual(["a1", "a2"]);
  });

  it("has nothing to drop when the user message is last or absent", () => {
    expect(splitTurnTail([first]).tail).toEqual([]);
    expect(splitTurnTail([answer1]).tail).toEqual([]);
  });

  describe("restoreDroppedTail", () => {
    it("puts the dropped answer back when nothing replaced it", () => {
      const restored = restoreDroppedTail(
        [first, answer1, second],
        [partial],
        "u2"
      );
      expect(restored.map((message) => message.id)).toEqual([
        "u1",
        "a1",
        "u2",
        "a2",
      ]);
    });

    it("keeps a replay that got further than the dropped answer", () => {
      const longer = buildMessage("a2", "assistant", "начало ответа, и ещё");
      const messages = [first, second, longer];
      expect(restoreDroppedTail(messages, [partial], "u2")).toEqual(messages);
    });

    it("puts the dropped answer back over a shorter replay", () => {
      const shorter = buildMessage("a2", "assistant", "на");
      const restored = restoreDroppedTail(
        [first, second, shorter],
        [partial],
        "u2"
      );
      expect(restored.at(-1)).toBe(partial);
    });

    it("does nothing for another turn or an empty drop", () => {
      const messages = [first, second];
      expect(restoreDroppedTail(messages, [partial], "u1")).toEqual(messages);
      expect(restoreDroppedTail(messages, [], "u2")).toEqual(messages);
    });
  });
});

describe("mergeAppendedMessages", () => {
  const user = buildMessage("u1", "user", "вопрос");
  const oldAnswer = buildMessage("a1", "assistant", "старый");

  it("appends an answer with a new id", () => {
    const answer = buildMessage("a2", "assistant", "новый");
    expect(mergeAppendedMessages([user], [answer])).toEqual([user, answer]);
  });

  it("replaces an answer with a known id, in place", () => {
    const fresh = buildMessage("a1", "assistant", "полный");
    expect(mergeAppendedMessages([user, oldAnswer], [fresh])).toEqual([
      user,
      fresh,
    ]);
  });

  it("applies several in order without ever duplicating an id", () => {
    const fresh = buildMessage("a1", "assistant", "полный");
    const extra = buildMessage("a3", "assistant", "второй");
    const merged = mergeAppendedMessages(
      [user, oldAnswer],
      [extra, fresh, fresh]
    );
    expect(merged.map((message) => message.id)).toEqual(["u1", "a1", "a3"]);
    expect(merged[1]).toBe(fresh);
  });

  it("returns a new list and leaves the input alone", () => {
    const messages = [user];
    const merged = mergeAppendedMessages(messages, []);
    expect(merged).toEqual(messages);
    expect(merged).not.toBe(messages);
  });
});

describe("parseAppendedMessage", () => {
  it("reads the JSON of an assistant message", () => {
    const message = buildMessage("a1", "assistant", "ответ");
    expect(parseAppendedMessage(JSON.stringify(message))).toEqual(message);
  });

  it.each([
    ["not a string", { id: "a1" }],
    ["broken JSON", "{oops"],
    ["a user message", JSON.stringify(buildMessage("u1", "user", "x"))],
    ["no parts", JSON.stringify({ id: "a1", role: "assistant" })],
    ["no id", JSON.stringify({ role: "assistant", parts: [] })],
    ["null", "null"],
  ])("skips %s", (_label, data) => {
    expect(parseAppendedMessage(data)).toBeNull();
  });
});

describe("pickRicherTail", () => {
  const tailOf = (text: string) => [buildMessage("a", "assistant", text)];

  it("keeps the original answer when the next replay was cut after one chunk", () => {
    const original = { anchorId: "u1", tail: tailOf("длинное начало ответа") };
    const cut = { anchorId: "u1", tail: tailOf("дл") };
    expect(pickRicherTail(original, cut)).toEqual(original);
  });

  it("takes the new one when it got further", () => {
    const first = { anchorId: "u1", tail: tailOf("дл") };
    const further = { anchorId: "u1", tail: tailOf("длинное начало") };
    expect(pickRicherTail(first, further)).toEqual(further);
  });

  it("never carries an answer over to another turn", () => {
    const old = { anchorId: "u1", tail: tailOf("старый длинный ответ") };
    const next = { anchorId: "u2", tail: tailOf("н") };
    expect(pickRicherTail(old, next)).toEqual(next);
  });

  it("takes the new one when nothing was dropped before", () => {
    const none = { anchorId: null, tail: [] };
    const first = { anchorId: "u1", tail: tailOf("начало") };
    expect(pickRicherTail(none, first)).toEqual(first);
  });
});

describe("the client's copy of the turn limit", () => {
  it("equals the server's", () => {
    expect(RECONNECT_DEADLINE_MS).toBe(TURN_MAY_RUN_FOR_MS);
  });
});
