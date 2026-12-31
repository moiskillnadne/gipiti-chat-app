import { describe, expect, it } from "vitest";

import {
  type DeletionLetter,
  type DeletionLetterEvent,
  hasCodeStep,
  toDeletionLetter,
} from "../deletion-letter";

const play = (...events: DeletionLetterEvent[]): DeletionLetter =>
  events.reduce(toDeletionLetter, "none" as DeletionLetter);

describe("deletion letter", () => {
  it("offers no boxes for the wait that follows a failed send", () => {
    // Act
    const letter = play("send_failed", "wait");

    // Assert
    expect(letter).toBe("failed");
    expect(hasCodeStep(letter)).toBe(false);
  });

  it("does not claim a letter for a wait with nothing seen", () => {
    expect(play("wait")).toBe("unknown");
    expect(play("send_failed", "closed", "wait")).toBe("unknown");
    expect(hasCodeStep("unknown")).toBe(true);
  });

  it("keeps a letter that left, whatever comes after", () => {
    expect(play("sent", "wait", "closed", "send_failed", "wait")).toBe("sent");
  });

  it("takes a later success over a failure", () => {
    expect(play("send_failed", "sent")).toBe("sent");
  });
});
