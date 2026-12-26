import { eq } from "drizzle-orm";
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
import { chat, memory, project } from "@/server/db/schema";
import { addFact } from "@/server/modules/memory/add-fact";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { deleteFact } from "@/server/modules/memory/delete-fact";
import { getMemory } from "@/server/modules/memory/get-memory";
import { listMemories } from "@/server/modules/memory/list-memories";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import { setMemoryEnabledForUser } from "@/server/modules/memory/set-memory-enabled-for-user";
import { updateFact } from "@/server/modules/memory/update-fact";
import {
  deleteUsers,
  seedProject,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { deleteProjectForUser } from "@/server/modules/projects/delete-project-for-user";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import {
  countRows,
  readFacts,
  readMemory,
  seedChatOfProject,
  seedFact,
} from "./seed-memory-data";

const createdUserIds: string[] = [];

const silence = (): void => {
  // The log lines are not the subject here.
};

type Account = { userId: string; projectId: string };

const seedAccount = async (): Promise<Account> => {
  const userId = await seedUser();
  createdUserIds.push(userId);
  return { userId, projectId: await seedProject({ userId }) };
};

const memoryIdOf = async (
  userId: string,
  projectId: string | null
): Promise<string> => (await ensureMemory({ userId, projectId })).id;

const fill = async (memoryId: string, count: number): Promise<void> => {
  for (let index = 0; index < count; index += 1) {
    await seedFact({ memoryId, text: `Fact number ${index}` });
  }
};

const added = async (
  userId: string,
  projectId: string | null,
  text: string
): Promise<string> => {
  const result = await addFact({ userId, projectId }, text);
  if (result.status !== "ok") {
    throw new Error(`Not added: ${result.status}`);
  }
  return result.fact.id;
};

describe("the user's writes of facts", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(silence);
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  it("reads an untouched memory as enabled and empty, writing nothing", async () => {
    const { userId, projectId } = await seedAccount();

    const result = await getMemory({ userId, projectId });

    expect(result).toEqual({
      status: "ok",
      memory: { isEnabled: true, items: [], limit: 40 },
    });
    expect(
      await db.select().from(memory).where(eq(memory.userId, userId))
    ).toHaveLength(0);
  });

  it("lists the account first, then the projects last changed first", async () => {
    const { userId } = await seedAccount();
    const older = await seedProject({
      userId,
      updatedAt: "2020-01-01 10:00:00",
    });
    const newer = await seedProject({
      userId,
      updatedAt: "2040-01-01 10:00:00",
    });
    const archived = await seedProject({ userId });
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, archived));
    await added(userId, null, "Lives in Belgrade");
    await added(userId, older, "The draft is due in January");
    await added(userId, older, "Sources after 2021 only");
    await setMemoryEnabledForUser({ userId, projectId: newer }, false);

    const memories = await listMemories(userId);

    expect(memories.account).toEqual({ isEnabled: true, factCount: 1 });
    expect(memories.projects).toEqual([
      { projectId: newer, isEnabled: false, factCount: 0 },
      expect.objectContaining({ factCount: 0 }),
      { projectId: older, isEnabled: true, factCount: 2 },
    ]);
  });

  it("lists nothing of another user's memories", async () => {
    const owner = await seedAccount();
    const other = await seedAccount();
    await added(owner.userId, null, "Private");
    await added(owner.userId, owner.projectId, "Also private");

    const memories = await listMemories(other.userId);

    expect(memories).toEqual({
      account: { isEnabled: true, factCount: 0 },
      projects: [{ projectId: other.projectId, isEnabled: true, factCount: 0 }],
    });
  });

  it("does not name a source chat of another user", async () => {
    const owner = await seedAccount();
    const other = await seedAccount();
    const foreignChat = await seedChatOfProject(other.userId, other.projectId);
    const memoryId = await memoryIdOf(owner.userId, null);
    await seedFact({ memoryId, text: "Due", sourceChatId: foreignChat });

    const result = await getMemory({ userId: owner.userId, projectId: null });

    expect(result).toMatchObject({
      memory: { items: [{ sourceChat: null }] },
    });
  });

  it("makes the row on a clear and reads nothing from before it", async () => {
    const { userId, projectId } = await seedAccount();

    await clearMemory({ userId, projectId });

    const [row] = await db
      .select()
      .from(memory)
      .where(eq(memory.projectId, projectId));
    expect(row?.readFrom).toBeInstanceOf(Date);
  });

  it("answers not found for the switch of a deleted project", async () => {
    const { userId, projectId } = await seedAccount();

    const [result] = await Promise.all([
      setMemoryEnabledForUser({ userId, projectId }, false),
      deleteProjectForUser({ userId, projectId }),
    ]);

    expect(["ok", "project_not_found"]).toContain(result.status);
    expect(await setMemoryEnabledForUser({ userId, projectId }, true)).toEqual({
      status: "project_not_found",
    });
  });

  it("stores a user fact and refuses the same text again", async () => {
    const { userId } = await seedAccount();

    const first = await addFact(
      { userId, projectId: null },
      "  Lives in\n«Belgrade» "
    );
    const second = await addFact(
      { userId, projectId: null },
      'lives in "belgrade".'
    );

    expect(first).toMatchObject({
      status: "ok",
      fact: { text: "Lives in «Belgrade»", origin: "user", sourceChat: null },
    });
    expect(second).toEqual({ status: "fact_exists" });
  });

  it("holds the limit under two adds at once", async () => {
    const { userId, projectId } = await seedAccount();
    const memoryId = await memoryIdOf(userId, projectId);
    await fill(memoryId, 39);

    const results = await Promise.all([
      addFact({ userId, projectId }, "One more"),
      addFact({ userId, projectId }, "And another"),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual([
      "memory_full",
      "ok",
    ]);
    expect((await countRows(memoryId)).facts).toBe(40);
  });

  it("changes edited_at of the memory with every write, and only then", async () => {
    const { userId } = await seedAccount();
    const scope = { userId, projectId: null };
    const memoryId = await memoryIdOf(userId, null);
    const editedAt = async (): Promise<number | undefined> =>
      (await readMemory(memoryId))?.editedAt?.getTime();
    vi.useFakeTimers({ toFake: ["Date"] });

    // The clock stands still: every write lands within one millisecond.
    const factId = await added(userId, null, "First");
    const afterAdd = await editedAt();
    await updateFact({ userId, factId, text: "Second" });
    const afterEdit = await editedAt();
    await updateFact({ userId, factId, text: " Second ", projectId: null });
    const afterNoChange = await editedAt();
    await setMemoryEnabledForUser(scope, false);
    const afterSwitch = await editedAt();
    await deleteFact({ userId, factId });
    const afterDelete = await editedAt();
    await clearMemory(scope);
    const afterClear = await editedAt();

    expect(afterEdit).toBeGreaterThan(afterAdd ?? Number.POSITIVE_INFINITY);
    expect(afterNoChange).toBe(afterEdit);
    expect(afterSwitch).toBe(afterEdit);
    expect(afterDelete).toBeGreaterThan(afterEdit ?? Number.POSITIVE_INFINITY);
    expect(afterClear).toBeGreaterThan(afterDelete ?? Number.POSITIVE_INFINITY);
  });

  it("makes a changed fact the user's own and leaves an unchanged one alone", async () => {
    const { userId, projectId } = await seedAccount();
    const memoryId = await memoryIdOf(userId, projectId);
    const chatId = await seedChatOfProject(userId, projectId);
    const factId = await seedFact({
      memoryId,
      text: "Due in January",
      sourceChatId: chatId,
    });
    const [before] = await readFacts(memoryId);

    const unchanged = await updateFact({
      userId,
      factId,
      text: "Due in January",
    });

    expect(unchanged).toMatchObject({
      status: "ok",
      fact: { origin: "chat", sourceChat: { id: chatId, title: "Chat" } },
    });
    expect((await readFacts(memoryId))[0]).toEqual(before);

    const changed = await updateFact({
      userId,
      factId,
      text: "Due in February",
    });

    expect(changed).toMatchObject({
      status: "ok",
      fact: { origin: "user", sourceChat: null, text: "Due in February" },
    });
  });

  it("does not name a source chat that is deleted", async () => {
    const { userId, projectId } = await seedAccount();
    const memoryId = await memoryIdOf(userId, projectId);
    const chatId = await seedChatOfProject(userId, projectId);
    await seedFact({ memoryId, text: "Due", sourceChatId: chatId });
    await db.delete(chat).where(eq(chat.id, chatId));

    const result = await getMemory({ userId, projectId });

    expect(result).toMatchObject({
      memory: { items: [{ sourceChat: null }] },
    });
  });

  it("moves a fact to the account memory and back", async () => {
    const { userId, projectId } = await seedAccount();
    const factId = await added(userId, projectId, "Likes tables");

    const out = await updateFact({ userId, factId, projectId: null });
    const accountId = await memoryIdOf(userId, null);

    expect(out.status).toBe("ok");
    expect((await readFacts(accountId)).map(({ id }) => id)).toEqual([factId]);
    expect((await readMemory(accountId))?.editedAt).toBeInstanceOf(Date);

    await updateFact({ userId, factId, projectId });

    expect(await readFacts(accountId)).toHaveLength(0);
    expect(
      (await readFacts(await memoryIdOf(userId, projectId))).map(({ id }) => id)
    ).toEqual([factId]);
  });

  it("refuses a move into a full memory or one that holds the text", async () => {
    const { userId, projectId } = await seedAccount();
    const factId = await added(userId, projectId, "Likes tables");
    const accountId = await memoryIdOf(userId, null);
    const same = await seedFact({ memoryId: accountId, text: "likes tables" });

    expect(await updateFact({ userId, factId, projectId: null })).toEqual({
      status: "fact_exists",
    });

    await deleteFact({ userId, factId: same });
    await fill(accountId, 40);

    expect(await updateFact({ userId, factId, projectId: null })).toEqual({
      status: "memory_full",
      limit: 40,
    });
  });

  it("does two opposite moves at once without a deadlock", async () => {
    const { userId, projectId } = await seedAccount();

    for (let round = 0; round < 5; round += 1) {
      const toAccount = await added(userId, projectId, `Out ${round}`);
      const toProject = await added(userId, null, `In ${round}`);

      const results = await Promise.all([
        updateFact({ userId, factId: toAccount, projectId: null }),
        updateFact({ userId, factId: toProject, projectId }),
      ]);

      expect(results.map(({ status }) => status)).toEqual(["ok", "ok"]);
    }
  });

  it("survives the project being deleted at the same time", async () => {
    const { userId, projectId } = await seedAccount();
    const factId = await added(userId, null, "Likes tables");

    const [moved, addedThere] = await Promise.all([
      updateFact({ userId, factId, projectId }),
      addFact({ userId, projectId }, "Due in January"),
      deleteProjectForUser({ userId, projectId }),
    ]);

    expect(["ok", "project_not_found"]).toContain(moved.status);
    expect(["ok", "project_not_found"]).toContain(addedThere.status);
    expect(await addFact({ userId, projectId }, "Later")).toEqual({
      status: "project_not_found",
    });
  });

  it("never touches another user's project or fact", async () => {
    const owner = await seedAccount();
    const other = await seedAccount();
    const factId = await added(owner.userId, owner.projectId, "Private");
    const memoryId = await memoryIdOf(owner.userId, owner.projectId);
    const before = await readFacts(memoryId);
    const foreign = { userId: other.userId, projectId: owner.projectId };
    const ownFact = await added(other.userId, null, "Mine");

    expect(await getMemory(foreign)).toEqual({ status: "project_not_found" });
    expect(await addFact(foreign, "Intruder")).toEqual({
      status: "project_not_found",
    });
    expect(await setMemoryEnabledForUser(foreign, false)).toEqual({
      status: "project_not_found",
    });
    expect(await clearMemory(foreign)).toEqual({
      status: "project_not_found",
    });
    expect(
      await updateFact({ userId: other.userId, factId, text: "Taken" })
    ).toEqual({ status: "fact_not_found" });
    expect(await deleteFact({ userId: other.userId, factId })).toEqual({
      status: "fact_not_found",
    });
    expect(
      await updateFact({
        userId: other.userId,
        factId: ownFact,
        projectId: owner.projectId,
      })
    ).toEqual({ status: "project_not_found" });
    expect(await readFacts(memoryId)).toEqual(before);
    expect((await readMemory(memoryId))?.isEnabled).toBe(true);
  });
});
