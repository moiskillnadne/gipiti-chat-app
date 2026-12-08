import { describe, expect, it } from "vitest";

import { resolveExpiresAt } from "../expiry";

const NOW = new Date("2026-12-08T10:00:00.000Z");

describe("resolveExpiresAt", () => {
  it("is null for a key that never expires", () => {
    expect(resolveExpiresAt("never", NOW)).toBeNull();
  });

  it("is undefined when the stored expiry is kept", () => {
    expect(resolveExpiresAt("keep", NOW)).toBeUndefined();
  });

  it.each([
    ["days30", "2027-01-07T10:00:00.000Z"],
    ["days90", "2027-03-08T10:00:00.000Z"],
    ["year1", "2027-12-08T10:00:00.000Z"],
  ] as const)("counts %s from now", (choice, expected) => {
    // Act
    const result = resolveExpiresAt(choice, NOW);

    // Assert
    expect(result).toBe(expected);
  });

  it("moves 29 February to a valid date for one year ahead", () => {
    // Arrange
    const leapDay = new Date("2028-02-29T12:00:00.000Z");

    // Act
    const result = resolveExpiresAt("year1", leapDay);

    // Assert
    expect(result).toBe("2029-03-01T12:00:00.000Z");
  });
});
