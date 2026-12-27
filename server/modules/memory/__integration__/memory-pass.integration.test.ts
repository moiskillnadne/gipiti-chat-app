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
import { chatMemoryState, memory, message } from "@/server/db/schema";
import { deleteChatForUser } from "@/server/modules/chat/delete-chat";
import { moveChat } from "@/server/modules/chat/move-chat";
import {
  claimMemories,
  releaseMemory,
} from "@/server/modules/memory/claim-memories";
import { upsertDueChat } from "@/server/modules/memory/queries/chat-memory-states";
import {
  deleteUsers,
  seedProject,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { claimOf, createdUserIds, deps, pass, scene } from "./run-pass";
import {
  addition,
  countRows,
  minutesAgo,
  modelAnswer,
  readFacts,
  readMemory,
  readState,
  type Scene,
  seedChatOfProject,
  seedFact,
  seedMessageText,
} from "./seed-memory-data";

/** How many facts there are and how far the chat was read. */
const readWritten = async (seeded: Scene) => ({
  facts: (await readFacts(seeded.memoryId)).length,
  mark:
    (await readState(seeded.chatId, seeded.memoryId))?.processedThrough ?? null,
});

const NOTHING_WRITTEN = { facts: 0, mark: null };

const silence = (): void => {
  // The log lines are not the subject here.
};

describe("a memory pass", () => {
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

  it("writes the fact and the mark, clears due and gives the lease back", async () => {
    const seeded = await scene();

    await pass(seeded);

    const [fact] = await readFacts(seeded.memoryId);
    expect(fact).toMatchObject({
      origin: "chat",
      sourceChatId: seeded.chatId,
      sourceMessageId: seeded.messageId,
    });
    expect(await readState(seeded.chatId, seeded.memoryId)).toMatchObject({
      processedThrough: seeded.messageAt,
      dueAt: null,
    });
    expect(await readMemory(seeded.memoryId)).toMatchObject({
      leaseToken: null,
      leaseUntil: null,
    });
  });

  it("gives one memory to one of two claims at once", async () => {
    const seeded = await scene();

    const [first, second] = await Promise.all([
      claimMemories(new Date(), 100),
      claimMemories(new Date(), 100),
    ]);

    const owners = [...first, ...second].filter(
      ({ id }) => id === seeded.memoryId
    );
    expect(owners).toHaveLength(1);
  });

  it("gives claims back with the longest waiting first", async () => {
    // Seeded newest due first, against the order the rows are stored in.
    const scenes: Scene[] = [];
    for (const waitedMinutes of [40, 90, 60]) {
      const seeded = await scene();
      await db
        .update(chatMemoryState)
        .set({ dueAt: minutesAgo(waitedMinutes) })
        .where(eq(chatMemoryState.memoryId, seeded.memoryId));
      scenes.push(seeded);
    }
    const seededIds = scenes.map(({ memoryId }) => memoryId);

    const claims = await claimMemories(new Date(), 100);

    expect(
      claims.map(({ id }) => id).filter((id) => seededIds.includes(id))
    ).toEqual([seededIds[1], seededIds[2], seededIds[0]]);
    expect(claims[0]).not.toHaveProperty("dueEpoch");
  });

  it("claims a memory again after its lease expired, and the old claim writes nothing", async () => {
    const seeded = await scene();
    let secondToken: string | undefined;

    await pass(seeded, async () => {
      await db
        .update(memory)
        .set({ leaseUntil: minutesAgo(1) })
        .where(eq(memory.id, seeded.memoryId));
      secondToken = (await claimOf(seeded.memoryId)).leaseToken;
    });

    expect(await readWritten(seeded)).toEqual(NOTHING_WRITTEN);
    // The old pass must not release the newer lease.
    expect((await readMemory(seeded.memoryId))?.leaseToken).toBe(secondToken);
  });

  it("does not release a lease it no longer holds", async () => {
    const seeded = await scene();
    const claim = await claimOf(seeded.memoryId);

    await releaseMemory({ ...claim, leaseToken: seeded.chatId });

    expect((await readMemory(seeded.memoryId))?.leaseToken).toBe(
      claim.leaseToken
    );
  });

  it("writes nothing for a chat moved away during the pass", async () => {
    const seeded = await scene();
    const otherProjectId = await seedProject({ userId: seeded.userId });

    await pass(seeded, () =>
      moveChat({
        userId: seeded.userId,
        chatId: seeded.chatId,
        projectId: otherProjectId,
      })
    );

    expect(await readWritten(seeded)).toEqual(NOTHING_WRITTEN);
    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
  });

  it("writes nothing for a chat deleted during the pass", async () => {
    const seeded = await scene();

    await pass(seeded, () =>
      deleteChatForUser({ userId: seeded.userId, chatId: seeded.chatId })
    );

    expect(await countRows(seeded.memoryId)).toEqual({ facts: 0, states: 0 });
  });

  it("writes nothing when the memory is disabled during the pass", async () => {
    const seeded = await scene();

    await pass(seeded, () =>
      db
        .update(memory)
        .set({ isEnabled: false })
        .where(eq(memory.id, seeded.memoryId))
    );

    expect(await readWritten(seeded)).toEqual(NOTHING_WRITTEN);
  });

  it("keeps the chat due for a message that arrives during the pass", async () => {
    const seeded = await scene();
    const laterDue = new Date(Date.now() + 30 * 60_000);

    await pass(seeded, async () => {
      await seedMessageText(seeded.chatId, "One more decision", new Date());
      await db.execute(
        sql`UPDATE "ChatMemoryState" SET "due_at" = ${laterDue.toISOString()}::timestamp, "attempts" = 0
            WHERE "chat_id" = ${seeded.chatId}`
      );
    });

    expect(await readFacts(seeded.memoryId)).toHaveLength(1);
    expect(await readState(seeded.chatId, seeded.memoryId)).toMatchObject({
      processedThrough: seeded.messageAt,
      dueAt: laterDue,
    });
  });

  it("writes nothing when the source message is deleted during the pass", async () => {
    const seeded = await scene();

    await pass(seeded, () =>
      db.delete(message).where(eq(message.id, seeded.messageId))
    );

    expect(await readWritten(seeded)).toEqual(NOTHING_WRITTEN);
  });

  it("writes nothing over the limit of 40 facts", async () => {
    const seeded = await scene();
    for (let index = 0; index < 40; index += 1) {
      await seedFact({ memoryId: seeded.memoryId, text: `Fact ${index}` });
    }

    await pass(seeded);

    expect(await readFacts(seeded.memoryId)).toHaveLength(40);
  });

  it("never changes a fact the user wrote", async () => {
    const seeded = await scene();
    const factId = await seedFact({
      memoryId: seeded.memoryId,
      text: "Mine",
      origin: "user",
    });

    await pass(
      seeded,
      undefined,
      modelAnswer([{ op: "remove", factId }, addition(seeded.messageId)])
    );

    expect((await readFacts(seeded.memoryId)).map(({ text }) => text)).toEqual([
      "Mine",
    ]);
  });

  it("puts off only what is due now while the flag is off", async () => {
    const seeded = await scene();
    deps.isEnabledForUser.mockResolvedValueOnce(false);

    await pass(seeded);

    expect(deps.extract).not.toHaveBeenCalled();
    const due = (await readState(seeded.chatId, seeded.memoryId))?.dueAt;
    expect(due?.getTime()).toBeGreaterThan(Date.now() + 5.9 * 3_600_000);
    expect((await readMemory(seeded.memoryId))?.leaseToken).toBeNull();
  });

  it("leaves a later due time alone while the flag is off", async () => {
    const seeded = await scene();
    const laterChatId = await seedChatOfProject(
      seeded.userId,
      seeded.projectId
    );
    const laterDue = new Date(Date.now() + 20 * 60_000);
    await upsertDueChat({
      chatId: laterChatId,
      memoryId: seeded.memoryId,
      readFrom: null,
      dueAt: laterDue,
    });
    deps.isEnabledForUser.mockResolvedValueOnce(false);

    await pass(seeded);

    expect((await readState(laterChatId, seeded.memoryId))?.dueAt).toEqual(
      laterDue
    );
  });

  it("clears what is due for a memory switched off", async () => {
    const seeded = await scene();
    await db
      .update(memory)
      .set({ isEnabled: false })
      .where(eq(memory.id, seeded.memoryId));

    await pass(seeded);

    expect(deps.extract).not.toHaveBeenCalled();
    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
  });
});
