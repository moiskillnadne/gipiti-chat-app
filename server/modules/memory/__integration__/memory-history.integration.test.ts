import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import { memory } from "@/server/db/schema";
import { moveChat } from "@/server/modules/chat/move-chat";
import {
  scheduleMessagePass,
  scheduleMovedChatPass,
} from "@/server/modules/memory/schedule-pass";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";
import {
  deleteUsers,
  seedProject,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { createdUserIds, deps, pass, scene } from "./run-pass";
import {
  minutesAgo,
  modelAnswer,
  readFacts,
  readState,
  type Scene,
  seedFact,
  seedMessageText,
} from "./seed-memory-data";

const scheduleDeps = { isEnabledForUser: async () => true };

const silence = (): void => {
  // The log lines are not the subject here.
};

/** Ends the pause after the last message. */
const makeDue = async (chatId: string): Promise<void> => {
  await db.execute(
    sql`UPDATE "ChatMemoryState"
        SET "due_at" = ${minutesAgo(1).toISOString()}::timestamp
        WHERE "chat_id" = ${chatId} AND "due_at" IS NOT NULL`
  );
};

/** The new messages the model was given in its latest call. */
const shownTexts = (): string[] =>
  (deps.extract.mock.lastCall?.[0].lines ?? [])
    .filter((line) => !line.isContext)
    .map((line) => line.text);

const say = async (
  seeded: Scene,
  text: string,
  createdAt: Date = new Date()
): Promise<void> => {
  await seedMessageText(seeded.chatId, text, createdAt);
};

const ELSEWHERE = "Elsewhere: the budget of the renovation is one million";
const BACK = "Back again: the second chapter is built on the survey";

describe("what a pass reads", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(silence);
    vi.spyOn(console, "warn").mockImplementation(silence);
    deps.extract.mockReset();
    deps.checkPassLimit.mockResolvedValue({ status: "allowed" });
  });

  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  it("never gives the model what was written while the memory was off", async () => {
    const seeded = await scene();
    await setMemoryEnabled(seeded, false);
    await say(seeded, "Secret plans written while remembering was off");
    await setMemoryEnabled(seeded, true);
    const messageAt = new Date(Date.now() + 5);
    const after = "Written after: the thesis is defended in the month of June";
    await say(seeded, after, messageAt);
    await scheduleMessagePass({ ...seeded, messageAt }, scheduleDeps);
    await makeDue(seeded.chatId);

    await pass(seeded, undefined, modelAnswer([]));

    expect(deps.extract).toHaveBeenCalledOnce();
    expect(shownTexts()).toEqual([after]);
  });

  it("keeps each memory's mark for a chat that moves away and back", async () => {
    const seeded = await scene();
    const { userId, chatId, projectId } = seeded;
    await pass(seeded, undefined, modelAnswer([]));
    const otherProjectId = await seedProject({ userId });

    await moveChat({ userId, chatId, projectId: otherProjectId });
    await scheduleMovedChatPass({ userId, chatId }, scheduleDeps);
    await say(seeded, ELSEWHERE);
    await moveChat({ userId, chatId, projectId });
    await scheduleMovedChatPass({ userId, chatId }, scheduleDeps);
    await say(seeded, BACK, new Date(Date.now() + 5));
    await db.execute(
      sql`UPDATE "ChatMemoryState" SET "due_at" = NULL
          WHERE "chat_id" = ${chatId} AND "memory_id" <> ${seeded.memoryId}`
    );
    await makeDue(chatId);
    await pass(seeded, undefined, modelAnswer([]));

    // The message read before the move is context now, not new.
    expect(shownTexts()).toEqual([ELSEWHERE, BACK]);
    expect((await readState(chatId, seeded.memoryId))?.dueAt).toBeNull();
  });

  it("leaves the rest of a long chat due at once", async () => {
    const seeded = await scene();
    for (let index = 0; index < 12; index += 1) {
      await say(
        seeded,
        `${index} ${"a long note ".repeat(400)}`,
        minutesAgo(20 - index)
      );
    }

    await pass(seeded, undefined, modelAnswer([]));

    const state = await readState(seeded.chatId, seeded.memoryId);
    expect(shownTexts().length).toBeLessThan(13);
    expect(state?.processedThrough).toBeInstanceOf(Date);
    expect(state?.dueAt?.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("writes nothing when a change no longer fits the facts", async () => {
    const seeded = await scene();

    await pass(seeded, () =>
      seedFact({
        memoryId: seeded.memoryId,
        text: "The thesis draft is due on 20 January",
        origin: "user",
      })
    );

    expect(await readFacts(seeded.memoryId)).toHaveLength(1);
    expect(await readState(seeded.chatId, seeded.memoryId)).toMatchObject({
      processedThrough: null,
      attempts: 1,
    });
  });

  it("writes nothing when the memory was switched on again during the pass", async () => {
    const seeded = await scene();

    await pass(seeded, () =>
      db
        .update(memory)
        .set({ readFrom: new Date() })
        .where(eq(memory.id, seeded.memoryId))
    );

    expect(await readFacts(seeded.memoryId)).toHaveLength(0);
    expect(await readState(seeded.chatId, seeded.memoryId)).toMatchObject({
      processedThrough: null,
      attempts: 1,
    });
  });
});
