import {
  claimMemories,
  releaseMemory,
} from "@/server/modules/memory/claim-memories";
import { describeError, logRun } from "@/server/modules/memory/log-pass";
import {
  CLAIMED_MEMORIES_PER_RUN,
  CONCURRENT_PASSES,
  PASS_START_DEADLINE_MS,
  RUN_DEADLINE_MS,
} from "@/server/modules/memory/memory-config";
import type { PassDeps } from "@/server/modules/memory/process-chat";
import { processMemory } from "@/server/modules/memory/process-memory";

/** One cron run: claims due memories and reads them, a few at a time. */
export const runMemoryPasses = async (
  deps: PassDeps
): Promise<{ claimed: number }> => {
  const startedAt = Date.now();
  const claims = await claimMemories(
    new Date(startedAt),
    CLAIMED_MEMORIES_PER_RUN
  );
  if (claims.length === 0) {
    return { claimed: 0 };
  }
  const deadlines = {
    startBefore: startedAt + PASS_START_DEADLINE_MS,
    abortSignal: AbortSignal.timeout(RUN_DEADLINE_MS),
  };
  const queue = [...claims];
  let released = 0;
  // A memory reached after the deadline is only given back: nothing starts.
  const work = async (): Promise<void> => {
    for (let claim = queue.shift(); claim; claim = queue.shift()) {
      if (Date.now() < deadlines.startBefore) {
        await processMemory(claim, deadlines, deps);
      } else {
        released += 1;
        await releaseMemory(claim).catch((error) => {
          // The lease expires by itself.
          console.error(
            "[memory] release failed",
            JSON.stringify({ memoryId: claim.id, ...describeError(error) })
          );
        });
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENT_PASSES }, work));
  logRun({
    claimed: claims.length,
    released,
    isFull: claims.length === CLAIMED_MEMORIES_PER_RUN,
    durationMs: Date.now() - startedAt,
  });

  return { claimed: claims.length };
};
