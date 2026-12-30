import { describe, expect, it } from "vitest";

import {
  type ChatStatus,
  getAnnouncement,
  NO_ANNOUNCEMENT,
} from "../get-announcement";

const announce = (statuses: ChatStatus[]): (string | null)[] => {
  let announcement = NO_ANNOUNCEMENT;

  return statuses.map((status) => {
    announcement = getAnnouncement(announcement, status);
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
    expect(announce(["submitted", "streaming", "error", "ready"])).toEqual([
      "a11y.preparing",
      "a11y.preparing",
      null,
      null,
    ]);
  });
});
