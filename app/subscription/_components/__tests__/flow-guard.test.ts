import { describe, expect, it } from "vitest";

import { createFlowGuard } from "@/app/subscription/_components/flow-guard";

describe("createFlowGuard", () => {
  it("keeps a flow current while nothing else happens", () => {
    // Arrange
    const guard = createFlowGuard();

    // Act
    const token = guard.begin();

    // Assert
    expect(guard.isCurrent(token)).toBe(true);
  });

  it("abandons a flow that was cancelled while its request was in flight", () => {
    // Arrange
    const guard = createFlowGuard();
    const token = guard.begin();

    // Act: the dialog is closed before the create call answers
    guard.cancel();

    // Assert
    expect(guard.isCurrent(token)).toBe(false);
  });

  it("abandons a flow when a newer one begins", () => {
    // Arrange
    const guard = createFlowGuard();
    const first = guard.begin();

    // Act
    const second = guard.begin();

    // Assert
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });
});
