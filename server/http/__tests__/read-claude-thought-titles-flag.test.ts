import { beforeEach, describe, expect, it, vi } from "vitest";

import { readClaudeThoughtTitlesFlag } from "@/server/http/read-claude-thought-titles-flag";

const run = vi.hoisted(() => vi.fn());

vi.mock("@/server/flags", () => ({ isClaudeThoughtTitlesEnabled: { run } }));

describe("readClaudeThoughtTitlesFlag", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it("evaluates the flag for the named account", async () => {
    run.mockResolvedValue(true);

    const isEnabled = await readClaudeThoughtTitlesFlag("user-1");

    expect(isEnabled).toBe(true);
    expect(run).toHaveBeenCalledWith({ identify: { user: { id: "user-1" } } });
  });

  it("counts a flag that cannot be read as off", async () => {
    run.mockRejectedValue(new TypeError("down"));

    const isEnabled = await readClaudeThoughtTitlesFlag("user-1");

    expect(isEnabled).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(
      "[claude-thought-titles] could not read the flag",
      { errorName: "TypeError" }
    );
  });
});
