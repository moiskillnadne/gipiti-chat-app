/** The account memory, and the wall between it and projects. */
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
import { chat } from "@/server/db/schema";
import { moveChat } from "@/server/modules/chat/move-chat";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import {
  scheduleMessagePass,
  scheduleMovedChatPass,
} from "@/server/modules/memory/schedule-pass";
import {
  deleteUsers,
  seedProject,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { deleteProjectForUser } from "@/server/modules/projects/delete-project-for-user";
import { deleteProject } from "@/server/modules/projects/queries/delete-project";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { createdUserIds, deps, pass } from "./run-pass";
import {
  addition,
  minutesAgo,
  modelAnswer,
  readFacts,
  readState,
  type Scene,
  seedChatOfProject,
  seedMessageText,
} from "./seed-memory-data";

const scheduleDeps = { isEnabledForUser: async () => true };

const silence = (): void => {
  // The log lines are not the subject here.
};

const OUTSIDE = "I have worked as an accountant in a small firm for years";
const INSIDE = "Inside the project: the client Romashka pays on the fifth day";
const ANSWER = "Inside the project: I will remember the terms of Romashka";
const AFTER = "After the move: always answer me briefly and without preambles";

/** After whatever the database clock has written by now. */
const soon = (): Date => new Date(Date.now() + 60_000);

/** A chat outside projects, due for the account memory. */
const accountScene = async (): Promise<Scene> => {
  const userId = await seedUser();
  createdUserIds.push(userId);
  const projectId = await seedProject({ userId });
  const chatId = await seedChatOfProject(userId, null);
  const messageAt = minutesAgo(60);
  const messageId = await seedMessageText(chatId, OUTSIDE, messageAt);
  const { id: memoryId } = await ensureMemory({ userId, projectId: null });
  await scheduleMessagePass(
    { userId, chatId, projectId: null, messageAt },
    scheduleDeps
  );
  await makeDue(chatId);

  return { userId, projectId, memoryId, chatId, messageId, messageAt };
};

const makeDue = async (chatId: string): Promise<void> => {
  await db.execute(
    sql`UPDATE "ChatMemoryState"
        SET "due_at" = ${minutesAgo(1).toISOString()}::timestamp
        WHERE "chat_id" = ${chatId} AND "due_at" IS NOT NULL`
  );
};

const move = async (
  { userId, chatId }: Scene,
  projectId: string | null
): Promise<void> => {
  await moveChat({ userId, chatId, projectId });
  await scheduleMovedChatPass({ userId, chatId }, scheduleDeps);
};

/** The chat goes on after leaving, and the account memory reads it. */
const writeAfterAndPass = async (seeded: Scene): Promise<void> => {
  const messageAt = soon();
  await seedMessageText(seeded.chatId, AFTER, messageAt);
  await scheduleMessagePass(
    { ...seeded, projectId: null, messageAt },
    scheduleDeps
  );
  await makeDue(seeded.chatId);
  await pass(seeded, undefined, modelAnswer([]));
};

const writeAnswer = async (chatId: string, at: Date): Promise<void> => {
  await db.execute(
    sql`INSERT INTO "Message_v2" ("chatId", "role", "parts", "attachments", "createdAt")
        VALUES (${chatId}, 'assistant',
          ${JSON.stringify([{ type: "text", text: ANSWER }])}::json, '[]'::json,
          ${at.toISOString()}::timestamp)`
  );
};

const writeInside = async (seeded: Scene): Promise<void> => {
  await seedMessageText(seeded.chatId, INSIDE, minutesAgo(10));
  await writeAnswer(seeded.chatId, minutesAgo(9));
};

/** Everything the model was given, context lines too. */
const shownTexts = (): string[] =>
  (deps.extract.mock.lastCall?.[0].lines ?? []).map((line) => line.text);

const leftAt = async (chatId: string): Promise<Date | null | undefined> => {
  const [row] = await db
    .select({ projectLeftAt: chat.projectLeftAt })
    .from(chat)
    .where(eq(chat.id, chatId));
  return row?.projectLeftAt;
};

describe("the account memory", () => {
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

  it("reads a chat outside projects with its own prompt", async () => {
    const seeded = await accountScene();

    await pass(seeded);

    expect(deps.extract.mock.calls[0]?.[0].scope).toBe("account");
    expect(await readFacts(seeded.memoryId)).toHaveLength(1);
    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
    expect(console.info).toHaveBeenCalledWith(
      "[memory] pass",
      expect.stringContaining('"scope":"account"')
    );
  });

  it("marks only a chat that leaves a project", async () => {
    const seeded = await accountScene();
    const otherProjectId = await seedProject({ userId: seeded.userId });

    await move(seeded, seeded.projectId);
    const afterEntering = await leftAt(seeded.chatId);
    await move(seeded, otherProjectId);

    expect(afterEntering).toBeNull();
    expect(await leftAt(seeded.chatId)).toBeInstanceOf(Date);
  });

  it("never reads what was written inside a project the chat was moved out of", async () => {
    const seeded = await accountScene();
    // The account had read the chat before it entered the project.
    await pass(seeded, undefined, modelAnswer([]));
    await move(seeded, seeded.projectId);
    await writeInside(seeded);

    await move(seeded, null);
    await writeAfterAndPass(seeded);

    expect(shownTexts()).toEqual([AFTER]);
  });

  it("reads no answer of a chat that left a project, however late", async () => {
    const seeded = await accountScene();
    await move(seeded, seeded.projectId);
    await move(seeded, null);
    // Dated after the move: finished late, regenerated, or a summary.
    await writeAnswer(seeded.chatId, soon());
    await writeAfterAndPass(seeded);

    expect(shownTexts()).toEqual([AFTER]);
  });

  it("does not let a fast app clock put project text after the mark", async () => {
    const seeded = await accountScene();
    await move(seeded, seeded.projectId);
    const ahead = new Date(Date.now() + 30_000);
    await seedMessageText(seeded.chatId, INSIDE, ahead);
    await db
      .update(chat)
      .set({ lastMessageAt: ahead })
      .where(eq(chat.id, seeded.chatId));

    await move(seeded, null);

    expect((await leftAt(seeded.chatId))?.getTime()).toBe(ahead.getTime() + 1);
  });

  it("schedules nothing for the move out itself", async () => {
    const seeded = await accountScene();
    await move(seeded, seeded.projectId);
    await db.execute(
      sql`UPDATE "ChatMemoryState" SET "due_at" = NULL WHERE "chat_id" = ${seeded.chatId}`
    );

    await move(seeded, null);

    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
  });

  it.each([
    ["v1", (seeded: Scene) => deleteProjectForUser(seeded)],
    [
      "legacy",
      (seeded: Scene) =>
        deleteProject({ id: seeded.projectId, userId: seeded.userId }),
    ],
  ])(
    "never reads what was written in a project deleted by the %s route",
    async (_route, remove) => {
      const seeded = await accountScene();
      await move(seeded, seeded.projectId);
      await writeInside(seeded);

      await remove(seeded);
      await writeAfterAndPass(seeded);

      expect(shownTexts()).toEqual([AFTER]);
    }
  );

  it("keeps its facts when the chat moves into a project", async () => {
    const seeded = await accountScene();
    await pass(seeded);

    await move(seeded, seeded.projectId);
    await db.execute(
      sql`UPDATE "ChatMemoryState" SET "due_at" = ${minutesAgo(1).toISOString()}::timestamp
          WHERE "chat_id" = ${seeded.chatId} AND "memory_id" = ${seeded.memoryId}`
    );
    deps.extract.mockReset();
    await pass(seeded);

    expect(deps.extract).not.toHaveBeenCalled();
    expect(await readFacts(seeded.memoryId)).toHaveLength(1);
    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
  });

  it("writes nothing for a chat moved into a project during the pass", async () => {
    const seeded = await accountScene();

    await pass(seeded, () => move(seeded, seeded.projectId));

    expect(await readFacts(seeded.memoryId)).toHaveLength(0);
  });

  it("writes nothing for a chat that was in a project and out again during the pass", async () => {
    const seeded = await accountScene();

    await pass(
      seeded,
      async () => {
        await move(seeded, seeded.projectId);
        await move(seeded, null);
      },
      modelAnswer([addition(seeded.messageId)])
    );

    expect(await readFacts(seeded.memoryId)).toHaveLength(0);
    expect(
      (await readState(seeded.chatId, seeded.memoryId))?.processedThrough
    ).toBeNull();
  });
});
