/** A pass is asked, the user writes, the answer arrives. */
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { addFact } from "@/server/modules/memory/add-fact";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { deleteFact } from "@/server/modules/memory/delete-fact";
import { updateFact } from "@/server/modules/memory/update-fact";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { createdUserIds, deps, pass, scene } from "./run-pass";
import {
  addition,
  modelAnswer,
  readFacts,
  readState,
  type Scene,
  seedFact,
} from "./seed-memory-data";

const silence = (): void => {
  // The log lines are not the subject here.
};

describe("a user's write during a pass", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(silence);
    vi.spyOn(console, "warn").mockImplementation(silence);
    deps.extract.mockReset();
    deps.checkPassLimit.mockResolvedValue({ status: "allowed" });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  /** The mark has not moved and the chat is due again after the back-off. */
  const readRetry = async ({ chatId, memoryId }: Scene) => {
    const state = await readState(chatId, memoryId);
    return {
      processedThrough: state.processedThrough,
      isDueLater: (state.dueAt?.getTime() ?? 0) > Date.now(),
      attempts: state.attempts,
    };
  };

  const RETRY_LATER = {
    processedThrough: null,
    isDueLater: true,
    attempts: 1,
  };

  it("discards the answer after a delete, so the fact does not come back", async () => {
    const seeded = await scene();
    const factId = await seedFact({
      memoryId: seeded.memoryId,
      text: "Something else",
    });

    await pass(seeded, () => deleteFact({ userId: seeded.userId, factId }));

    expect(await readFacts(seeded.memoryId)).toHaveLength(0);
    expect(await readRetry(seeded)).toEqual(RETRY_LATER);
  });

  it("discards the answer after an edit and keeps the user's version", async () => {
    const seeded = await scene();
    const factId = await seedFact({
      memoryId: seeded.memoryId,
      text: "Due in January",
    });

    await pass(
      seeded,
      () => updateFact({ userId: seeded.userId, factId, text: "Due in March" }),
      modelAnswer([
        {
          op: "update",
          factId,
          text: "Due on 20 January",
          sourceMessageId: seeded.messageId,
        },
      ])
    );

    expect((await readFacts(seeded.memoryId)).map(({ text }) => text)).toEqual([
      "Due in March",
    ]);
    expect(await readRetry(seeded)).toEqual(RETRY_LATER);
  });

  it("discards the answer after an add", async () => {
    const seeded = await scene();

    await pass(seeded, () => addFact(seeded, "The thesis is due 20.01"));

    expect(await readFacts(seeded.memoryId)).toHaveLength(1);
    expect(await readRetry(seeded)).toEqual(RETRY_LATER);
  });

  it("writes nothing after a clear and never reads those messages", async () => {
    const seeded = await scene();
    await seedFact({ memoryId: seeded.memoryId, text: "Old fact" });

    await pass(seeded, () => clearMemory(seeded));

    expect(await readFacts(seeded.memoryId)).toHaveLength(0);
    const state = await readState(seeded.chatId, seeded.memoryId);
    expect(state.dueAt?.getTime()).toBeGreaterThan(Date.now());

    // The retry: nothing written before the clear is shown to the model.
    deps.extract.mockReset();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: (state.dueAt?.getTime() ?? 0) + 1,
    });
    await pass(seeded, undefined, modelAnswer([addition(seeded.messageId)]));
    vi.useRealTimers();

    expect(deps.extract).not.toHaveBeenCalled();
    expect(await readFacts(seeded.memoryId)).toHaveLength(0);
  });

  it("applies as before when the user wrote nothing", async () => {
    const seeded = await scene();

    await pass(seeded);

    expect(await readFacts(seeded.memoryId)).toHaveLength(1);
  });
});
