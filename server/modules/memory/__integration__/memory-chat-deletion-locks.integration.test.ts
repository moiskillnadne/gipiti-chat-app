/**
 * "Delete all chats" at the same moment as a write of many facts or states.
 * The deletion locks its chats, then each chat's removal reaches its facts
 * and states. A write that took those before waiting for the chats would
 * deadlock with it.
 */
import { asc, eq, sql } from "drizzle-orm";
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
import { chat, chatMemoryState } from "@/server/db/schema";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { createdUserIds, scene } from "./run-pass";
import {
  countRows,
  type Scene,
  seedChatOfProject,
  seedFact,
} from "./seed-memory-data";

const silence = (): void => {
  // The log lines are not the subject here.
};

/** Resolves once a session of this database waits for a lock. */
const waitForBlockedSession = async (): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [row] = await db.execute<{ waiting: number }>(
      sql`SELECT count(*)::int AS "waiting" FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`
    );
    if (row.waiting > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Nothing waited for a lock");
};

/** Two chats, each the source of a fact and with a due state. */
const seedTwoChats = async (): Promise<Scene & { otherChatId: string }> => {
  const seeded = await scene();
  const otherChatId = await seedChatOfProject(seeded.userId, seeded.projectId);
  await db.insert(chatMemoryState).values({
    chatId: otherChatId,
    memoryId: seeded.memoryId,
    dueAt: new Date(),
  });
  for (const sourceChatId of [seeded.chatId, otherChatId]) {
    await seedFact({
      memoryId: seeded.memoryId,
      text: `From ${sourceChatId}`,
      sourceChatId,
    });
  }
  return { ...seeded, otherChatId };
};

/** Deletes both chats, the second first, with `write` started in between. */
const deleteChatsDuring = async (
  { userId, chatId, otherChatId }: Scene & { otherChatId: string },
  write: () => Promise<unknown>
): Promise<void> => {
  let writing: Promise<unknown> | undefined;
  await db.transaction(async (tx) => {
    await tx
      .select({ id: chat.id })
      .from(chat)
      .where(eq(chat.userId, userId))
      .orderBy(asc(chat.id))
      .for("update");
    await tx.delete(chat).where(eq(chat.id, otherChatId));
    writing = write();
    await waitForBlockedSession();
    await tx.delete(chat).where(eq(chat.id, chatId));
  });
  await writing;
};

describe("a memory write against a deletion of chats", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(silence);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  it("clears without a deadlock", async () => {
    const seeded = await seedTwoChats();

    await deleteChatsDuring(seeded, () => clearMemory(seeded));

    expect(await countRows(seeded.memoryId)).toEqual({ facts: 0, states: 0 });
  });

  it("switches off without a deadlock", async () => {
    const seeded = await seedTwoChats();

    await deleteChatsDuring(seeded, () => setMemoryEnabled(seeded, false));

    expect(await countRows(seeded.memoryId)).toEqual({ facts: 2, states: 0 });
  });
});
