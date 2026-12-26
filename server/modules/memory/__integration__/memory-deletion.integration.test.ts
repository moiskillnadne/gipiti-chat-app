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
import { chat, project, user } from "@/server/db/schema";
import { deleteChatForUser } from "@/server/modules/chat/delete-chat";
import { listFacts } from "@/server/modules/memory/queries/list-facts";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { deleteProjectForUser } from "@/server/modules/projects/delete-project-for-user";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { createdUserIds, deps, pass, scene } from "./run-pass";
import {
  countRows,
  readFacts,
  readMemory,
  type Scene,
} from "./seed-memory-data";

const silence = (): void => {
  // The log lines are not the subject here.
};

describe("memory and deletions", () => {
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

  const seedRemembered = async (): Promise<Scene> => {
    const seeded = await scene();
    await pass(seeded);
    return seeded;
  };

  it("takes a project's memory with the project", async () => {
    const seeded = await seedRemembered();

    await deleteProjectForUser(seeded);

    expect(await readMemory(seeded.memoryId)).toBeUndefined();
    expect(await countRows(seeded.memoryId)).toEqual({
      facts: 0,
      states: 0,
    });
  });

  it("keeps the facts of a deleted chat, without their source chat", async () => {
    const seeded = await seedRemembered();

    await deleteChatForUser(seeded);

    expect(await countRows(seeded.memoryId)).toEqual({
      facts: 1,
      states: 0,
    });
    expect((await readFacts(seeded.memoryId))[0]?.sourceChatId).toBeNull();
    const [fact] = await listFacts(seeded.memoryId, seeded.chatId);
    expect(fact?.lostSource).toBeNull();
  });

  it("takes everything with the user", async () => {
    const seeded = await seedRemembered();

    await db.delete(user).where(eq(user.id, seeded.userId));

    expect(await readMemory(seeded.memoryId)).toBeUndefined();
    expect(
      await db.select().from(chat).where(eq(chat.id, seeded.chatId))
    ).toHaveLength(0);
    expect(
      await db.select().from(project).where(eq(project.id, seeded.projectId))
    ).toHaveLength(0);
  });

  it("waits for a project deletion in flight instead of deadlocking", async () => {
    // A deletion reaches the project's chats before its memory, so a write
    // that locked the memory first would deadlock with it.
    const seeded = await scene();
    let passing: Promise<void> | undefined;

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT 1 FROM "Project" WHERE "id" = ${seeded.projectId} FOR UPDATE`
      );
      await tx
        .update(chat)
        .set({ projectId: null })
        .where(eq(chat.id, seeded.chatId));
      passing = pass(seeded);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx.delete(project).where(eq(project.id, seeded.projectId));
    });
    await passing;

    expect(console.warn).not.toHaveBeenCalled();
    expect(await countRows(seeded.memoryId)).toEqual({ facts: 0, states: 0 });
  });
});
