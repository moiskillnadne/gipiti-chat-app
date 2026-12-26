/**
 * "Delete all chats" at the same moment as a write of many facts or states.
 * The deletion locks its chats, then each chat's removal reaches its facts
 * and states. A write that took those before waiting for the chats would
 * deadlock with it.
 */
import { asc, eq } from "drizzle-orm";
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
import { chat, chatMemoryState, memoryFact } from "@/server/db/schema";
import { applyOperations } from "@/server/modules/memory/apply-operations";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { claimOf, createdUserIds, scene } from "./run-pass";
import {
  addition,
  countRows,
  readFacts,
  readState,
  type Scene,
  seedChatOfProject,
  seedFact,
} from "./seed-memory-data";
import { waitForBlockedSessions } from "./wait-for-blocked-sessions";

const silence = (): void => {
  // The log lines are not the subject here.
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
    await waitForBlockedSessions(1);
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

  it("lets a pass that rewrites another chat's fact wait without a deadlock", async () => {
    // The pass needs its own chat before any fact, and so does the deletion.
    const seeded = await seedTwoChats();
    const claim = await claimOf(seeded.memoryId);
    const state = await readState(seeded.chatId, seeded.memoryId);
    let status: string | undefined;

    await deleteChatsDuring(seeded, async () => {
      status = await applyOperations({
        claim,
        memoryReadFrom: null,
        memoryEditedAt: null,
        shownFacts: [],
        projectLeftAt: null,
        chatId: seeded.chatId,
        processedThrough: null,
        dueAt: state.dueAt as Date,
        coveredThrough: seeded.messageAt,
        hasMore: false,
        operations: [addition(seeded.messageId)],
        lostFacts: [],
        sources: new Map([[seeded.messageId, seeded.messageAt]]),
      });
    });

    expect(status).toBe("moved");
    expect(await countRows(seeded.memoryId)).toEqual({ facts: 2, states: 0 });
  });

  it("leaves a pass for later when another chat's deletion holds a fact", async () => {
    // Only the other chat is deleted, so the pass gets its own chat at once.
    const seeded = await seedTwoChats();
    const secondFactId = await seedFact({
      memoryId: seeded.memoryId,
      text: "Second of the other chat",
      sourceChatId: seeded.otherChatId,
    });
    const claim = await claimOf(seeded.memoryId);
    const state = await readState(seeded.chatId, seeded.memoryId);
    const facts = await readFacts(seeded.memoryId);
    const factIds = facts
      .filter(({ sourceChatId }) => sourceChatId === seeded.otherChatId)
      .map(({ id }) => id);

    const status = await db.transaction(async (tx) => {
      // What the deletion has reached so far: one of its two facts.
      await tx
        .update(memoryFact)
        .set({ sourceChatId: null })
        .where(eq(memoryFact.id, secondFactId));

      return await applyOperations({
        claim,
        memoryReadFrom: null,
        memoryEditedAt: null,
        shownFacts: [],
        projectLeftAt: null,
        chatId: seeded.chatId,
        processedThrough: null,
        dueAt: state.dueAt as Date,
        coveredThrough: seeded.messageAt,
        hasMore: false,
        operations: factIds.map((factId) => ({ op: "remove", factId })),
        lostFacts: [],
        sources: new Map([[seeded.messageId, seeded.messageAt]]),
      });
    });

    expect(factIds).toHaveLength(2);
    expect(status).toBe("conflict");
    expect((await countRows(seeded.memoryId)).facts).toBe(3);
  });
});
