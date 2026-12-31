import { afterEach, describe, expect, it, vi } from "vitest";

import { isAppIntegrationReturnEnabled } from "@/server/flags";
import { readAppIntegrationReturn } from "@/server/http/read-app-integration-return";

vi.mock("server-only", () => ({}));

describe("readAppIntegrationReturn", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is declared off by default", () => {
    expect(isAppIntegrationReturnEnabled.defaultValue).toBe(false);
  });

  it("asks the flag for the named user", async () => {
    // Arrange
    const run = vi
      .spyOn(isAppIntegrationReturnEnabled, "run")
      .mockResolvedValue(true);

    // Act
    const isEnabled = await readAppIntegrationReturn("user-1");

    // Assert
    expect(isEnabled).toBe(true);
    expect(run).toHaveBeenCalledWith({
      identify: { user: { id: "user-1" } },
    });
  });

  it("is off, with one warning, when the flag cannot be read", async () => {
    // Arrange
    vi.spyOn(isAppIntegrationReturnEnabled, "run").mockRejectedValue(
      new TypeError("no flags")
    );
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    const isEnabled = await readAppIntegrationReturn("user-1");

    // Assert
    expect(isEnabled).toBe(false);
    expect(warn.mock.calls).toEqual([
      [
        "[integrations] could not read the flag",
        { flag: "isAppIntegrationReturnEnabled", errorName: "TypeError" },
      ],
    ]);
  });
});
