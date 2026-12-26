/** One claimed pass with a stand-in for the model. */
import { vi } from "vitest";

import { claimMemories } from "@/server/modules/memory/claim-memories";
import type { PassDeps } from "@/server/modules/memory/process-chat";
import { processMemory } from "@/server/modules/memory/process-memory";

import {
  addition,
  modelAnswer,
  type Scene,
  seedScene,
} from "./seed-memory-data";

export const createdUserIds: string[] = [];

export const scene = async (): Promise<Scene> => {
  const seeded = await seedScene();
  createdUserIds.push(seeded.userId);
  return seeded;
};

export const deps = {
  isEnabledForUser: vi.fn(async () => true),
  checkPassLimit: vi.fn<PassDeps["checkPassLimit"]>(),
  extract: vi.fn<PassDeps["extract"]>(),
};

export const claimOf = async (memoryId: string) => {
  const claims = await claimMemories(new Date(), 100);
  const claim = claims.find(({ id }) => id === memoryId);
  if (!claim) {
    throw new Error("The memory was not claimed");
  }
  return claim;
};

/** One pass; `during` runs while the model is "thinking". */
export const pass = async (
  seeded: Scene,
  during: () => Promise<unknown> = async () => Promise.resolve(),
  answer = modelAnswer([addition(seeded.messageId)])
): Promise<void> => {
  const claim = await claimOf(seeded.memoryId);
  deps.extract.mockImplementationOnce(async () => {
    await during();
    return answer;
  });
  await processMemory(
    claim,
    {
      startBefore: Date.now() + 60_000,
      abortSignal: new AbortController().signal,
    },
    deps
  );
};
