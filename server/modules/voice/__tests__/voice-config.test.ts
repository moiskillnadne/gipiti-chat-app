import { describe, expect, it } from "vitest";

import { utcDayBounds } from "@/server/modules/voice/voice-config";

describe("utcDayBounds", () => {
  it("returns the UTC midnights around a moment", () => {
    // Act
    const bounds = utcDayBounds(new Date("2026-03-04T23:59:59.999Z"));

    // Assert
    expect(bounds.dayStart.toISOString()).toBe("2026-03-04T00:00:00.000Z");
    expect(bounds.resetAt.toISOString()).toBe("2026-03-05T00:00:00.000Z");
  });

  it("puts midnight itself in the new day", () => {
    // Act
    const bounds = utcDayBounds(new Date("2026-03-05T00:00:00.000Z"));

    // Assert
    expect(bounds.dayStart.toISOString()).toBe("2026-03-05T00:00:00.000Z");
  });
});
