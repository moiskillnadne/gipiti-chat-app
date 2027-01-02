import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isLifecycleEmailsEnabled } from "@/server/flags";
import {
  LIFECYCLE_EMAILS_FLAG_TIMEOUT_MS,
  readLifecycleEmailsFlag,
  readLifecycleEmailsFlagState,
} from "@/server/http/read-lifecycle-emails-flag";

// The flag definition and the flag library are real; only the service that
// holds the values is replaced.
const decide = vi.hoisted(() => vi.fn());

vi.mock("@flags-sdk/vercel", () => ({
  vercelAdapter: () => ({ adapterId: "test", decide }),
}));
vi.mock("@/server/experiments/landing-flag-adapter", () => ({
  landingFlagAdapter: () => ({ adapterId: "test-landing", decide }),
}));

/** A request of its own, so that the library does not read `next/headers`. */
const runRealFlag = (userId: string): Promise<boolean> =>
  isLifecycleEmailsEnabled.run({
    identify: { user: { id: userId } },
    request: { headers: {}, cookies: {} } as NonNullable<
      Parameters<typeof isLifecycleEmailsEnabled.run>[0]["request"]
    >,
  });

describe("the flag of the letters", () => {
  beforeEach(() => {
    decide.mockReset();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // The proof that a failed read is not swallowed: with a `defaultValue` on the
  // flag this would resolve to it.
  it("rejects when the service fails", async () => {
    decide.mockRejectedValue(new Error("no answer"));

    await expect(runRealFlag("user-1")).rejects.toThrow("no answer");
  });

  it.each([
    [true, "on"],
    [false, "off"],
  ])("tells a value of %s as %s", async (value, state) => {
    const run = vi
      .spyOn(isLifecycleEmailsEnabled, "run")
      .mockResolvedValue(value);

    await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe(state);
    await expect(readLifecycleEmailsFlag("user-1")).resolves.toBe(value);
    expect(run).toHaveBeenCalledWith({ identify: { user: { id: "user-1" } } });
  });

  it("tells a failure as unknown, and as off to a screen", async () => {
    vi.spyOn(isLifecycleEmailsEnabled, "run").mockRejectedValue(
      new TypeError("down")
    );

    await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe(
      "unknown"
    );
    await expect(readLifecycleEmailsFlag("user-1")).resolves.toBe(false);
  });

  it("tells no answer in time as unknown", async () => {
    vi.useFakeTimers();
    vi.spyOn(isLifecycleEmailsEnabled, "run").mockReturnValue(
      new Promise(() => {
        // Never answers.
      })
    );

    const reading = readLifecycleEmailsFlagState("user-1");
    await vi.advanceTimersByTimeAsync(LIFECYCLE_EMAILS_FLAG_TIMEOUT_MS);

    await expect(reading).resolves.toBe("unknown");
  });
});
