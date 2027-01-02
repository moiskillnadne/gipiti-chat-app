import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RETENTION_DISCOUNT_FLAG_TIMEOUT_MS,
  readRetentionDiscountFlag,
} from "@/server/http/read-retention-discount-flag";

const run = vi.hoisted(() => vi.fn());

vi.mock("@/server/flags", () => ({ isRetentionDiscountEnabled: { run } }));

describe("readRetentionDiscountFlag", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("evaluates the flag for the named account", async () => {
    run.mockResolvedValue(true);

    const isEnabled = await readRetentionDiscountFlag("user-1");

    expect(isEnabled).toBe(true);
    expect(run).toHaveBeenCalledWith({ identify: { user: { id: "user-1" } } });
  });

  it("counts a flag that cannot be read as off", async () => {
    run.mockRejectedValue(new TypeError("down"));

    const isEnabled = await readRetentionDiscountFlag("user-1");

    expect(isEnabled).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(
      "[retention-discount] could not read the flag",
      { errorName: "TypeError" }
    );
  });

  it("counts a flag with no answer in time as off", async () => {
    vi.useFakeTimers();
    run.mockReturnValue(
      new Promise(() => {
        // Never answers.
      })
    );

    const reading = readRetentionDiscountFlag("user-1");
    await vi.advanceTimersByTimeAsync(RETENTION_DISCOUNT_FLAG_TIMEOUT_MS);

    expect(await reading).toBe(false);
  });
});
