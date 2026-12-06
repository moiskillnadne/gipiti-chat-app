import { describe, expect, it } from "vitest";
import {
  decideResumeState,
  shouldReplayLatestStream,
  TURN_MAY_RUN_FOR_MS,
} from "../resume-state";

const at = (minute: number): Date => new Date(Date.UTC(2026, 0, 1, 12, minute));
const message = (id: string, role: string, minute: number) => ({
  id,
  role,
  createdAt: at(minute),
});
// Two minutes after the start of the test timeline: every turn here is young.
const NOW = at(2);
const idsOf = (messages: { id: string }[]) => messages.map((item) => item.id);

describe("decideResumeState", () => {
  it("is not_stored for an empty chat", () => {
    expect(decideResumeState([], "u1", null, NOW)).toEqual({
      state: "not_stored",
      messagesToAppend: [],
    });
  });

  it("is not_stored when the message is not in the chat", () => {
    const stored = [message("u0", "user", 0), message("a0", "assistant", 1)];

    expect(decideResumeState(stored, "u1", null, NOW).state).toBe("not_stored");
  });

  it("is finished with the one assistant message that follows", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    const decision = decideResumeState(stored, "u1", at(0), NOW);

    expect(decision.state).toBe("finished");
    expect(idsOf(decision.messagesToAppend)).toEqual(["a1"]);
  });

  it("returns several assistant messages in order", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("a2", "assistant", 2),
    ];

    const decision = decideResumeState(stored, "u1", at(0), NOW);

    expect(idsOf(decision.messagesToAppend)).toEqual(["a1", "a2"]);
  });

  it("is pending when nothing follows the message", () => {
    const stored = [message("a0", "assistant", 0), message("u1", "user", 1)];

    expect(decideResumeState(stored, "u1", at(1), NOW)).toEqual({
      state: "pending",
      messagesToAppend: [],
    });
  });

  it("does not return an assistant message that comes before it", () => {
    const stored = [
      message("a0", "assistant", 0),
      message("u1", "user", 1),
      message("a1", "assistant", 2),
    ];

    const decision = decideResumeState(stored, "u1", at(1), NOW);

    expect(idsOf(decision.messagesToAppend)).toEqual(["a1"]);
  });

  it("is outdated for an id of an assistant message: it is not a user turn", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    expect(decideResumeState(stored, "a1", null, NOW).state).toBe("outdated");
  });

  it("is outdated for an earlier turn, with nothing to append", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("u2", "user", 2),
      message("a2", "assistant", 3),
    ];

    const decision = decideResumeState(stored, "u1", at(0), NOW);

    expect(decision).toEqual({ state: "outdated", messagesToAppend: [] });
  });

  it("is pending after a regenerate: the old answer is older than the turn", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    const decision = decideResumeState(stored, "u1", at(5), NOW);

    expect(decision).toEqual({ state: "pending", messagesToAppend: [] });
  });

  it("returns only the answers of the latest turn", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("a2", "assistant", 6),
    ];

    const decision = decideResumeState(stored, "u1", at(5), NOW);

    expect(decision.state).toBe("finished");
    expect(idsOf(decision.messagesToAppend)).toEqual(["a2"]);
  });

  it("counts an answer created at exactly the turn start (the equality case)", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 5)];

    expect(decideResumeState(stored, "u1", at(5), NOW).state).toBe("finished");
  });

  it("accepts every answer when the chat has no stream row", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    expect(decideResumeState(stored, "u1", null, NOW).state).toBe("finished");
  });
});

describe("decideResumeState pending versus abandoned", () => {
  const stored = [message("u1", "user", 0)];
  const startedAt = at(0);
  const elapsedSince = (elapsedMs: number): Date =>
    new Date(startedAt.getTime() + elapsedMs);

  it("is pending while the stream row is younger than the limit plus margin", () => {
    const decision = decideResumeState(
      stored,
      "u1",
      startedAt,
      elapsedSince(TURN_MAY_RUN_FOR_MS - 1)
    );

    expect(decision.state).toBe("pending");
  });

  it("is abandoned at exactly the limit plus margin", () => {
    const decision = decideResumeState(
      stored,
      "u1",
      startedAt,
      elapsedSince(TURN_MAY_RUN_FOR_MS)
    );

    expect(decision.state).toBe("abandoned");
  });

  it("uses a limit of 800 s and a margin of 60 s", () => {
    expect(TURN_MAY_RUN_FOR_MS).toBe(860_000);
  });

  it("is pending without a stream row while the anchor is young", () => {
    const decision = decideResumeState(stored, "u1", null, elapsedSince(1000));

    expect(decision.state).toBe("pending");
  });

  it("is abandoned without a stream row once the anchor is old", () => {
    const decision = decideResumeState(
      stored,
      "u1",
      null,
      elapsedSince(TURN_MAY_RUN_FOR_MS)
    );

    expect(decision.state).toBe("abandoned");
  });

  it("starts the turn at the anchor, not at an older stream row (young)", () => {
    const anchorLater = [message("u1", "user", 30)];

    const decision = decideResumeState(anchorLater, "u1", at(0), at(31));

    expect(decision.state).toBe("pending");
  });

  it("starts the turn at the anchor, not at an older stream row (old)", () => {
    const anchorLater = [message("u1", "user", 30)];
    const oldRowNow = new Date(at(30).getTime() + TURN_MAY_RUN_FOR_MS + 1000);

    const decision = decideResumeState(anchorLater, "u1", at(0), oldRowNow);

    expect(decision.state).toBe("abandoned");
  });

  it("is pending for a regenerate: an old anchor, a new stream row, young", () => {
    const regenerated = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
    ];

    const decision = decideResumeState(regenerated, "u1", at(60), at(61));

    expect(decision).toEqual({ state: "pending", messagesToAppend: [] });
  });

  it("is outdated when a later user message was sent and nothing answers", () => {
    const withLater = [message("u1", "user", 0), message("u2", "user", 1)];

    const decision = decideResumeState(withLater, "u1", at(0), NOW);

    expect(decision).toEqual({ state: "outdated", messagesToAppend: [] });
  });

  it("is outdated when the answer sorts after the later user message", () => {
    const withLater = [
      message("u1", "user", 0),
      message("u2", "user", 1),
      message("a1", "assistant", 2),
    ];

    const decision = decideResumeState(withLater, "u1", at(0), NOW);

    expect(decision).toEqual({ state: "outdated", messagesToAppend: [] });
  });

  it("stays finished however old the stream row is", () => {
    const answered = [message("u1", "user", 0), message("a1", "assistant", 1)];

    const decision = decideResumeState(
      answered,
      "u1",
      startedAt,
      elapsedSince(TURN_MAY_RUN_FOR_MS * 10)
    );

    expect(decision.state).toBe("finished");
  });

  it("stays not_stored however old the stream row is", () => {
    expect(
      decideResumeState(
        stored,
        "nope",
        startedAt,
        elapsedSince(TURN_MAY_RUN_FOR_MS * 2)
      ).state
    ).toBe("not_stored");
  });
});

describe("shouldReplayLatestStream", () => {
  it("is false when the anchor is not stored", () => {
    const stored = [message("u1", "user", 0)];

    expect(shouldReplayLatestStream(stored, "u2", at(1))).toBe(false);
  });

  it("is false when the anchor is not the latest user message", () => {
    const stored = [message("u1", "user", 0), message("u2", "user", 2)];

    expect(shouldReplayLatestStream(stored, "u1", at(3))).toBe(false);
  });

  it("is true for the latest user message with a newer stream", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    expect(shouldReplayLatestStream(stored, "u1", at(0))).toBe(true);
  });

  it("is true for a regenerate: an old anchor and a newer stream row", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    expect(shouldReplayLatestStream(stored, "u1", at(9))).toBe(true);
  });

  it("is false when the stream row is older than the anchor", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("u2", "user", 5),
    ];

    expect(shouldReplayLatestStream(stored, "u2", at(1))).toBe(false);
  });

  it("is false without a stream row", () => {
    const stored = [message("u1", "user", 0)];

    expect(shouldReplayLatestStream(stored, "u1", null)).toBe(false);
  });
});
