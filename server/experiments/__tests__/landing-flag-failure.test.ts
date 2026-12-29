import { describe, expect, it, vi } from "vitest";

import { isNewLandingEnabled } from "@/server/flags";

// The real flags library; only the adapter's lookup is replaced.
const decide = vi.hoisted(() => vi.fn());
vi.mock("@flags-sdk/vercel", () => ({
  createVercelAdapter: () => () => ({ decide }),
  vercelAdapter: () => ({ decide }),
}));

const run = (): Promise<boolean> =>
  isNewLandingEnabled.run({
    identify: { visitor: { id: "visitor-1" } },
    request: { headers: {}, cookies: {} } as never,
  });

describe("a failed read of isNewLandingEnabled", () => {
  it("rejects instead of answering with a default", async () => {
    // Arrange
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    decide.mockRejectedValue(new Error("Definition not found"));

    // Act / Assert
    await expect(run()).rejects.toThrow("Definition not found");
  });
});
