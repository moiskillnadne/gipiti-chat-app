import { afterAll, afterEach, describe, expect, it } from "vitest";

import { loadAnswerMemory } from "@/server/modules/memory/load-answer-memory";
import {
  listAnswerFacts,
  listAnswerMemories,
} from "@/server/modules/memory/queries/answer-memories";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { type Scene, seedFact, seedScene } from "./seed-memory-data";

const createdUserIds: string[] = [];

/** A user with an account fact and two project facts. */
const seedRemembered = async (): Promise<Scene & { accountId: string }> => {
  const seeded = await seedScene();
  createdUserIds.push(seeded.userId);
  const { id: accountId } = await ensureMemory({
    userId: seeded.userId,
    projectId: null,
  });
  await seedFact({ memoryId: accountId, text: "About me" });
  await seedFact({ memoryId: seeded.memoryId, text: "First of the project" });
  await seedFact({ memoryId: seeded.memoryId, text: "Second of the project" });
  return { ...seeded, accountId };
};

describe("the memory a turn answers with", () => {
  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  it("holds the account's facts and the project's, oldest first", async () => {
    const seeded = await seedRemembered();

    const memory = await loadAnswerMemory(seeded);

    expect(memory?.account.records).toBe('{"kind":"fact","text":"About me"}');
    expect(memory?.project.records).toBe(
      '{"kind":"fact","text":"First of the project"}\n{"kind":"fact","text":"Second of the project"}'
    );
  });

  it("never reads another user's memory", async () => {
    const owner = await seedRemembered();
    const stranger = await seedRemembered();

    const rows = await listAnswerMemories(stranger.userId, owner.projectId);
    const facts = await listAnswerFacts(stranger.userId, [
      owner.accountId,
      owner.memoryId,
    ]);

    expect(rows.map((row) => row.id)).toEqual([stranger.accountId]);
    expect(facts).toEqual([]);
  });

  it("still uses the facts of a memory switched off", async () => {
    const seeded = await seedRemembered();
    await setMemoryEnabled(seeded, false);

    const memory = await loadAnswerMemory(seeded);

    expect(memory?.project.count).toBe(2);
    expect(memory?.isRememberingOff).toBe(true);
  });
});
