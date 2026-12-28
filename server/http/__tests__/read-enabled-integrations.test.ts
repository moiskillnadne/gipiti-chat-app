import { beforeEach, describe, expect, it, vi } from "vitest";

import { readEnabledIntegrations } from "@/server/http/read-enabled-integrations";

const mocks = vi.hoisted(() => ({
  gmail: vi.fn(),
  google_calendar: vi.fn(),
  linear: vi.fn(),
}));

vi.mock("@/server/flags", () => ({
  INTEGRATION_FLAGS: {
    gmail: { run: mocks.gmail },
    google_calendar: { run: mocks.google_calendar },
    linear: { run: mocks.linear },
  },
}));

describe("readEnabledIntegrations", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    mocks.gmail.mockResolvedValue(false);
    mocks.google_calendar.mockResolvedValue(true);
    mocks.linear.mockResolvedValue(true);
  });

  it("returns only the services whose flag is on for the account", async () => {
    // Act
    const enabled = await readEnabledIntegrations("user-1");

    // Assert
    expect([...enabled]).toEqual(["google_calendar", "linear"]);
    expect(mocks.gmail).toHaveBeenCalledWith({
      identify: { user: { id: "user-1" } },
    });
  });

  it("counts a flag that cannot be read as off and keeps the others", async () => {
    // Arrange
    mocks.google_calendar.mockRejectedValue(new TypeError("down"));

    // Act
    const enabled = await readEnabledIntegrations("user-1");

    // Assert
    expect([...enabled]).toEqual(["linear"]);
    expect(console.warn).toHaveBeenCalledWith(
      "[integrations] could not read the flag",
      { provider: "google_calendar", errorName: "TypeError" }
    );
  });
});
