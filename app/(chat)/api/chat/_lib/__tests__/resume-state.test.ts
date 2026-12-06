import { describe, expect, it } from "vitest";
import { decideResumeState } from "../resume-state";

const at = (minute: number): Date => new Date(Date.UTC(2026, 0, 1, 12, minute));
const message = (id: string, role: string, minute: number) => ({
  id,
  role,
  createdAt: at(minute),
});
const idsOf = (messages: { id: string }[]) => messages.map((item) => item.id);

describe("decideResumeState", () => {
  it("is not_stored for an empty chat", () => {
    expect(decideResumeState([], "u1", null)).toEqual({
      state: "not_stored",
      messagesToAppend: [],
    });
  });

  it("is not_stored when the message is not in the chat", () => {
    const stored = [message("u0", "user", 0), message("a0", "assistant", 1)];

    expect(decideResumeState(stored, "u1", null).state).toBe("not_stored");
  });

  it("is finished with the one assistant message that follows", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    const decision = decideResumeState(stored, "u1", at(0));

    expect(decision.state).toBe("finished");
    expect(idsOf(decision.messagesToAppend)).toEqual(["a1"]);
  });

  it("returns several assistant messages in order", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("a2", "assistant", 2),
    ];

    const decision = decideResumeState(stored, "u1", at(0));

    expect(idsOf(decision.messagesToAppend)).toEqual(["a1", "a2"]);
  });

  it("is pending when nothing follows the message", () => {
    const stored = [message("a0", "assistant", 0), message("u1", "user", 1)];

    expect(decideResumeState(stored, "u1", at(1))).toEqual({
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

    const decision = decideResumeState(stored, "u1", at(1));

    expect(idsOf(decision.messagesToAppend)).toEqual(["a1"]);
  });

  it("treats an id of an assistant message as the anchor too", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    expect(decideResumeState(stored, "a1", null).state).toBe("pending");
  });

  it("stops at the next user turn", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("u2", "user", 2),
      message("a2", "assistant", 3),
    ];

    const decision = decideResumeState(stored, "u1", at(0));

    expect(idsOf(decision.messagesToAppend)).toEqual(["a1"]);
  });

  it("is pending after a regenerate: the old answer is older than the turn", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    const decision = decideResumeState(stored, "u1", at(5));

    expect(decision).toEqual({ state: "pending", messagesToAppend: [] });
  });

  it("returns only the answers of the latest turn", () => {
    const stored = [
      message("u1", "user", 0),
      message("a1", "assistant", 1),
      message("a2", "assistant", 6),
    ];

    const decision = decideResumeState(stored, "u1", at(5));

    expect(decision.state).toBe("finished");
    expect(idsOf(decision.messagesToAppend)).toEqual(["a2"]);
  });

  it("counts an answer created exactly at the turn start", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 5)];

    expect(decideResumeState(stored, "u1", at(5)).state).toBe("finished");
  });

  it("accepts every answer when the chat has no stream row", () => {
    const stored = [message("u1", "user", 0), message("a1", "assistant", 1)];

    expect(decideResumeState(stored, "u1", null).state).toBe("finished");
  });
});
