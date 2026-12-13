import { describe, expect, it } from "vitest";
import {
  isStoredUserMessage,
  isTurnSuperseded,
  resolveUserMessageCreatedAt,
} from "../turn-superseded";

const TURN_CREATED_AT = new Date("2026-10-30T10:00:00.000Z");

describe("isTurnSuperseded", () => {
  it("is false while the turn's own message is still stored as it was", () => {
    expect(isTurnSuperseded(TURN_CREATED_AT, TURN_CREATED_AT)).toBe(false);
  });

  it("is false when the user sent the next message before the stopped answer was saved", () => {
    // Only the turn's own row is consulted, so message B (stored later, with
    // its own id) cannot make the answer to A stale.
    const rowOfA = new Date(TURN_CREATED_AT.getTime());

    expect(isTurnSuperseded(TURN_CREATED_AT, rowOfA)).toBe(false);
  });

  it("is false for a regenerate: the turn kept the stored row's timestamp", () => {
    const storedTimestamp = new Date("2026-10-30T09:00:00.000Z");

    expect(
      isTurnSuperseded(storedTimestamp, new Date(storedTimestamp.getTime()))
    ).toBe(false);
  });

  it("is true when an edit of the last message re-saved it with a new timestamp", () => {
    expect(
      isTurnSuperseded(TURN_CREATED_AT, new Date("2026-10-30T10:00:20.000Z"))
    ).toBe(true);
  });

  it("is true when an edit of an earlier message deleted the row", () => {
    expect(isTurnSuperseded(TURN_CREATED_AT, undefined)).toBe(true);
  });
});

describe("resolveUserMessageCreatedAt", () => {
  const INSERTED_AT = new Date("2026-10-30T10:05:00.000Z");

  it("carries the STORED timestamp when the message is already stored", () => {
    const storedAt = new Date("2026-10-30T09:00:00.000Z");

    const resolved = resolveUserMessageCreatedAt(
      [
        { id: "other", createdAt: new Date("2026-10-30T08:00:00.000Z") },
        { id: "user-message-1", createdAt: storedAt },
      ],
      "user-message-1",
      INSERTED_AT
    );

    expect(resolved).toBe(storedAt);
  });

  it("carries exactly the inserted timestamp when the message is new", () => {
    const resolved = resolveUserMessageCreatedAt(
      [{ id: "other", createdAt: new Date("2026-10-30T08:00:00.000Z") }],
      "user-message-1",
      INSERTED_AT
    );

    expect(resolved).toBe(INSERTED_AT);
  });
});

describe("isStoredUserMessage with resolveUserMessageCreatedAt", () => {
  const INSERTED_AT = new Date("2026-10-30T10:00:00.000Z");
  const isResend = (stored: { id: string; createdAt: Date }[]): boolean =>
    isStoredUserMessage(
      resolveUserMessageCreatedAt(stored, "m-1", INSERTED_AT),
      INSERTED_AT
    );

  it("is false for a new message whose own row is already in the history read", () => {
    // The read raced with the insert and saw the row this request wrote.
    expect(isResend([{ id: "m-1", createdAt: new Date(INSERTED_AT) }])).toBe(
      false
    );
  });

  it("is false for a new message absent from the history read", () => {
    expect(
      isResend([{ id: "m-0", createdAt: new Date("2026-10-30T09:00:00.000Z") }])
    ).toBe(false);
  });

  it("is true for a regenerate: the row exists with an earlier timestamp", () => {
    expect(
      isResend([{ id: "m-1", createdAt: new Date("2026-10-30T09:00:00.000Z") }])
    ).toBe(true);
  });
});
