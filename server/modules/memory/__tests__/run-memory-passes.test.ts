import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ClaimedMemory,
  claimMemories,
  releaseMemory,
} from "@/server/modules/memory/claim-memories";
import { CLAIMED_MEMORIES_PER_RUN } from "@/server/modules/memory/memory-config";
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

const buildClaims = (count: number): ClaimedMemory[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `memory-${index}`,
    userId: "user-1",
    projectId: "project-1",
    leaseToken: "token",
  }));

const claims = buildClaims(12);

const deps = {} as PassDeps;

describe("runMemoryPasses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: 0 });
    vi.mocked(claimMemories).mockResolvedValue(claims);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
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

  it("logs one line for a run that kept up", async () => {
    vi.mocked(processMemory).mockImplementation(async () => {
      await Promise.resolve();
      vi.setSystemTime(1500);
    });

    await runMemoryPasses(deps);

    expect(console.info).toHaveBeenCalledExactlyOnceWith(
      "[memory] run",
      JSON.stringify({
        claimed: 12,
        released: 0,
        isFull: false,
        durationMs: 1500,
      })
    );
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("warns when the claim is full", async () => {
    vi.mocked(claimMemories).mockResolvedValue(
      buildClaims(CLAIMED_MEMORIES_PER_RUN)
    );

    await runMemoryPasses(deps);

    expect(claimMemories).toHaveBeenCalledWith(
      new Date(0),
      CLAIMED_MEMORIES_PER_RUN
    );
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      "[memory] run",
      expect.stringContaining('"isFull":true')
    );
  });

  it("warns with the number given back after the deadline", async () => {
    vi.mocked(processMemory).mockImplementation(async () => {
      await Promise.resolve();
      vi.setSystemTime(240_000);
    });

    await runMemoryPasses(deps);

    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      "[memory] run",
      expect.stringContaining('"released":7')
    );
  });

  it("warns when a run reaches the deadline with nothing to give back", async () => {
    vi.mocked(claimMemories).mockResolvedValue(buildClaims(3));
    vi.mocked(processMemory).mockImplementation(async () => {
      await Promise.resolve();
      vi.setSystemTime(240_000);
    });

    await runMemoryPasses(deps);

    expect(releaseMemory).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      "[memory] run",
      expect.stringContaining('"released":0')
    );
  });

  it("logs nothing for an empty run", async () => {
    vi.mocked(claimMemories).mockResolvedValue([]);

    await expect(runMemoryPasses(deps)).resolves.toEqual({ claimed: 0 });

    expect(console.info).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });
});
