import { beforeEach, describe, expect, it, vi } from "vitest";

import { touchApiKeyLastUsed } from "@/server/modules/api-keys/queries/touch-api-key-last-used";

import { recordApiKeyUse } from "../record-key-use";

vi.mock("@/server/modules/api-keys/queries/touch-api-key-last-used", () => ({
  touchApiKeyLastUsed: vi.fn(),
}));

const KEY_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const NOW = new Date("2026-12-08T10:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

describe("recordApiKeyUse", () => {
  it("asks the conditional touch to run for the key at the given time", async () => {
    await recordApiKeyUse(KEY_ID, NOW);

    expect(touchApiKeyLastUsed).toHaveBeenCalledWith({
      keyId: KEY_ID,
      now: NOW,
    });
  });

  it("never rejects: a failed write is logged with the key id only", async () => {
    vi.mocked(touchApiKeyLastUsed).mockRejectedValue(new Error("db down"));

    await expect(recordApiKeyUse(KEY_ID, NOW)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(
      "[public-api] could not record the key use",
      { apiKeyId: KEY_ID, error: "db down" }
    );
  });
});
