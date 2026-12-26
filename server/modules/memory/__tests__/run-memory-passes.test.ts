import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ClaimedMemory,
  claimMemories,
  releaseMemory,
} from "@/server/modules/memory/claim-memories";
import type { PassDeps } from "@/server/modules/memory/process-chat";
import { processMemory } from "@/server/modules/memory/process-memory";
import { runMemoryPasses } from "@/server/modules/memory/run-memory-passes";

vi.mock("@/server/modules/memory/claim-memories", () => ({
  claimMemories: vi.fn(),
  releaseMemory: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/server/modules/memory/process-memory", () => ({
  processMemory: vi.fn(),
}));

const claims: ClaimedMemory[] = Array.from({ length: 12 }, (_, index) => ({
  id: `memory-${index}`,
  userId: "user-1",
  projectId: "project-1",
  leaseToken: "token",
}));

const deps = {} as PassDeps;

describe("runMemoryPasses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: 0 });
    vi.mocked(claimMemories).mockResolvedValue(claims);
  });

  it("runs five passes at a time", async () => {
    let running = 0;
    let mostRunning = 0;
    vi.mocked(processMemory).mockImplementation(async () => {
      running += 1;
      mostRunning = Math.max(mostRunning, running);
      await Promise.resolve();
      running -= 1;
    });

    await expect(runMemoryPasses(deps)).resolves.toEqual({ claimed: 12 });

    expect(mostRunning).toBe(5);
    expect(processMemory).toHaveBeenCalledTimes(12);
    expect(releaseMemory).not.toHaveBeenCalled();
  });

  it("starts nothing after the deadline and gives the rest back", async () => {
    vi.mocked(processMemory).mockImplementation(async () => {
      await Promise.resolve();
      vi.setSystemTime(240_000);
    });

    await runMemoryPasses(deps);

    expect(processMemory).toHaveBeenCalledTimes(5);
    expect(vi.mocked(releaseMemory).mock.calls.map(([claim]) => claim)).toEqual(
      claims.slice(5)
    );
  });
});
