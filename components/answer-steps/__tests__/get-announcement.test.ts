import { describe, expect, it } from "vitest";

import {
  type ChatStatus,
  getAnnouncement,
  NO_ANNOUNCEMENT,
  type TurnState,
} from "../get-announcement";

type Turn = ChatStatus | (Partial<TurnState> & { status: ChatStatus });

const announce = (turns: Turn[]): (string | null)[] => {
  let announcement = NO_ANNOUNCEMENT;

  return turns.map((turn) => {
    const state = typeof turn === "string" ? { status: turn } : turn;
    announcement = getAnnouncement(announcement, {
      isReconnecting: false,
      isBroken: false,
      ...state,
    });
    return announcement.key;
  });
};

describe("getAnnouncement", () => {
  it("says nothing for a chat that was only loaded", () => {
    expect(announce(["ready", "ready"])).toEqual([null, null]);
  });

  it("says that an answer is prepared and then that it is ready", () => {
    expect(announce(["submitted", "streaming", "ready", "ready"])).toEqual([
      "a11y.preparing",
      "a11y.preparing",
      "a11y.ready",
      "a11y.ready",
    ]);
  });

  it("does not call a request that brought nothing ready", () => {
    expect(announce(["submitted", "ready"])).toEqual(["a11y.preparing", null]);
  });

  it("says nothing of a failed answer", () => {
    expect(announce(["streaming", "error", "ready"])).toEqual([
      "a11y.preparing",
      null,
      null,
    ]);
  });

  it("says nothing of a stopped answer", () => {
    expect(
      announce(["streaming", { status: "ready", isBroken: true }])
    ).toEqual(["a11y.preparing", null]);
  });

  it("waits for a lost connection to be recovered", () => {
    expect(
      announce([
        "streaming",
        { status: "error", isReconnecting: true },
        "ready",
      ])
    ).toEqual(["a11y.preparing", null, "a11y.ready"]);
  });
});
