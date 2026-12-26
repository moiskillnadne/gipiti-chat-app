/** A pass is asked, the user writes, the answer arrives. */
import { and, eq } from "drizzle-orm";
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
import { chatMemoryState, memory } from "@/server/db/schema";
import { addFact } from "@/server/modules/memory/add-fact";
import { applyOperations } from "@/server/modules/memory/apply-operations";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { deleteFact } from "@/server/modules/memory/delete-fact";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import { updateFact } from "@/server/modules/memory/update-fact";
import type { AcceptedOperation } from "@/server/modules/memory/validate-operations";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { claimOf, createdUserIds, deps, pass, scene } from "./run-pass";
import {
  addition,
  minutesAgo,
  modelAnswer,
  readFacts,
  readState,
  type Scene,
  seedFact,
} from "./seed-memory-data";
import { waitForBlockedSessions } from "./wait-for-blocked-sessions";

const DELETED = "The supervisor is Irina";
const NEW = "The thesis draft is due on 20 January";

const silence = (): void => {
  // The log lines are not the subject here.
};

const textsOf = async (memoryId: string): Promise<string[]> =>
  (await readFacts(memoryId)).map(({ text }) => text);

/** The pass after: nothing of the messages already read may come back. */
const runNextPass = async (seeded: Scene): Promise<void> => {
  await db
    .update(chatMemoryState)
    .set({ dueAt: minutesAgo(1) })
    .where(
      and(
        eq(chatMemoryState.chatId, seeded.chatId),
        eq(chatMemoryState.memoryId, seeded.memoryId)
      )
    );
  deps.extract.mockReset();
  await pass(
    seeded,
    undefined,
    modelAnswer([addition(seeded.messageId, DELETED)])
  );
};

/** The mark is past the messages and the chat waits for a new one. */
const readMark = async ({ chatId, memoryId, messageAt }: Scene) => {
  const state = await readState(chatId, memoryId);
  return {
    isRead: state.processedThrough?.getTime() === messageAt.getTime(),
    dueAt: state.dueAt,
    attempts: state.attempts,
  };
};

const READ = { isRead: true, dueAt: null, attempts: 0 };

describe("a user's write during a pass", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(silence);
    vi.spyOn(console, "warn").mockImplementation(silence);
    deps.extract.mockReset();
    deps.checkPassLimit.mockResolvedValue({ status: "allowed" });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  const seedOld = async (): Promise<Scene & { factId: string }> => {
    const seeded = await scene();
    const factId = await seedFact({
      memoryId: seeded.memoryId,
      text: DELETED,
    });
    return { ...seeded, factId };
  };

  const adds = ({ messageId }: Scene, ...more: AcceptedOperation[]) =>
    modelAnswer([...more, addition(messageId, NEW)]);

  it("keeps the new fact and not the one deleted meanwhile", async () => {
    const seeded = await seedOld();
    const { userId, factId } = seeded;

    await pass(seeded, () => deleteFact({ userId, factId }), adds(seeded));

    expect(await textsOf(seeded.memoryId)).toEqual([NEW]);
    expect(await readMark(seeded)).toEqual(READ);

    await runNextPass(seeded);

    expect(deps.extract).not.toHaveBeenCalled();
    expect(await textsOf(seeded.memoryId)).toEqual([NEW]);
  });

  it("does the same for a fact moved out of the project", async () => {
    const seeded = await seedOld();
    const { userId, factId } = seeded;
    const account = await ensureMemory({ userId, projectId: null });

    await pass(
      seeded,
      () => updateFact({ userId, factId, projectId: null }),
      adds(seeded, addition(seeded.messageId, DELETED))
    );
    await runNextPass(seeded);

    expect(await textsOf(seeded.memoryId)).toEqual([NEW]);
    expect(await textsOf(account.id)).toEqual([DELETED]);
  });

  it.each(["update", "remove"] as const)(
    "drops an %s of a deleted fact and writes the rest",
    async (op) => {
      const seeded = await seedOld();
      const { userId, factId, messageId } = seeded;
      const change: AcceptedOperation =
        op === "remove"
          ? { op, factId }
          : {
              op,
              factId,
              text: "The supervisor is Irina P.",
              sourceMessageId: messageId,
            };

      await pass(
        seeded,
        () => deleteFact({ userId, factId }),
        adds(seeded, change)
      );

      expect(await textsOf(seeded.memoryId)).toEqual([NEW]);
      expect(await readMark(seeded)).toEqual(READ);
    }
  );

  it("keeps the user's version of an edited fact", async () => {
    const seeded = await seedOld();
    const { userId, factId, messageId } = seeded;

    await pass(
      seeded,
      () => updateFact({ userId, factId, text: "The supervisor is Anna" }),
      adds(
        seeded,
        {
          op: "update",
          factId,
          text: "The supervisor is Irina P.",
          sourceMessageId: messageId,
        },
        addition(messageId, DELETED)
      )
    );

    expect(await textsOf(seeded.memoryId)).toEqual([
      "The supervisor is Anna",
      NEW,
    ]);
    expect(await readMark(seeded)).toEqual(READ);
  });

  it("does not bring back a lost fact the user deleted", async () => {
    const seeded = await scene();
    const { userId, chatId } = seeded;
    // Its source message is gone, so the model is not shown it.
    const factId = await seedFact({
      memoryId: seeded.memoryId,
      text: DELETED,
      sourceChatId: chatId,
      sourceMessageId: seeded.userId,
    });

    await pass(
      seeded,
      () => deleteFact({ userId, factId }),
      adds(seeded, addition(seeded.messageId, DELETED))
    );

    expect(await textsOf(seeded.memoryId)).toEqual([NEW]);
  });

  it("does not write twice what the user added meanwhile", async () => {
    const seeded = await scene();

    await pass(seeded, () => addFact(seeded, NEW), adds(seeded));

    expect(await textsOf(seeded.memoryId)).toEqual([NEW]);
    expect(await readMark(seeded)).toEqual(READ);
  });

  it("writes nothing after a clear and never reads those messages", async () => {
    const seeded = await seedOld();

    await pass(seeded, () => clearMemory(seeded), adds(seeded));

    expect(await textsOf(seeded.memoryId)).toEqual([]);
    const state = await readState(seeded.chatId, seeded.memoryId);
    expect(state.dueAt?.getTime()).toBeGreaterThan(Date.now());

    // The retry: nothing written before the clear is shown to the model.
    deps.extract.mockReset();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: (state.dueAt?.getTime() ?? 0) + 1,
    });
    await pass(seeded, undefined, adds(seeded));

    expect(deps.extract).not.toHaveBeenCalled();
    expect(await textsOf(seeded.memoryId)).toEqual([]);
  });

  it("keeps a merge whole when the user deletes its target", async () => {
    const seeded = await seedOld();
    const { userId, memoryId, messageId } = seeded;
    const otherId = await seedFact({ memoryId, text: "Fridays are busy" });

    await pass(
      seeded,
      () => deleteFact({ userId, factId: otherId }),
      modelAnswer([
        { op: "remove", factId: seeded.factId },
        {
          op: "update",
          factId: otherId,
          text: "Irina is busy on Fridays",
          sourceMessageId: messageId,
        },
      ])
    );

    expect(await textsOf(memoryId)).toEqual([DELETED]);
    expect(await readMark(seeded)).toEqual(READ);
  });

  /** A memory with room for one fact, and a pass ready to add one. */
  const seedLastPlace = async () => {
    const seeded = await scene();
    for (let index = 0; index < 39; index += 1) {
      await seedFact({ memoryId: seeded.memoryId, text: `Fact ${index}` });
    }
    const claim = await claimOf(seeded.memoryId);
    const state = await readState(seeded.chatId, seeded.memoryId);
    const shownFacts = await readFacts(seeded.memoryId);
    const apply = () =>
      applyOperations({
        claim,
        memoryReadFrom: null,
        memoryEditedAt: null,
        shownFacts,
        projectLeftAt: null,
        chatId: seeded.chatId,
        processedThrough: null,
        dueAt: state.dueAt as Date,
        coveredThrough: seeded.messageAt,
        hasMore: false,
        operations: [addition(seeded.messageId, NEW)],
        lostFacts: [],
        sources: new Map([[seeded.messageId, seeded.messageAt]]),
      });
    const type = () => addFact(seeded, "Typed by the user");

    return { ...seeded, apply, type };
  };

  /** Both wait for the memory's row, and get it in the order they asked. */
  const inOrder = async <TFirst, TSecond>(
    memoryId: string,
    first: () => Promise<TFirst>,
    second: () => Promise<TSecond>
  ): Promise<[TFirst, TSecond]> => {
    let waiting: [Promise<TFirst>, Promise<TSecond>] | undefined;
    await db.transaction(async (tx) => {
      await tx
        .select({ id: memory.id })
        .from(memory)
        .where(eq(memory.id, memoryId))
        .for("update");
      const running = first();
      await waitForBlockedSessions(1);
      waiting = [running, second()];
      await waitForBlockedSessions(2);
    });
    return await Promise.all(waiting as [Promise<TFirst>, Promise<TSecond>]);
  };

  it("refuses the user's add when the pass takes the last place", async () => {
    const { memoryId, apply, type } = await seedLastPlace();

    const [status, added] = await inOrder(memoryId, apply, type);

    expect(status).toBe("applied");
    expect(added.status).toBe("memory_full");
    expect(await textsOf(memoryId)).toContain(NEW);
  });

  it("drops the pass's fact when the user takes the last place", async () => {
    const { memoryId, apply, type } = await seedLastPlace();

    const [added, status] = await inOrder(memoryId, type, apply);

    expect(added.status).toBe("ok");
    expect(status).toBe("applied");
    expect(await textsOf(memoryId)).not.toContain(NEW);
    expect(await readFacts(memoryId)).toHaveLength(40);
  });
});
