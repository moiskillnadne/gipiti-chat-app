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
import { memoryFact, message } from "@/server/db/schema";
import { listFacts } from "@/server/modules/memory/queries/list-facts";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import { createdUserIds, deps, pass, scene } from "./run-pass";
import {
  addition,
  minutesAgo,
  modelAnswer,
  readFacts,
  readState,
  type Scene,
  seedChatOfProject,
  seedFact,
  seedMessageText,
} from "./seed-memory-data";

const silence = (): void => {
  // The log lines are not the subject here.
};

/** A fact taken from the scene's one message. */
const seedSourced = (seeded: Scene, text: string): Promise<string> =>
  seedFact({
    memoryId: seeded.memoryId,
    text,
    sourceChatId: seeded.chatId,
    sourceMessageId: seeded.messageId,
  });

const deleteSource = (seeded: Scene) =>
  db.delete(message).where(eq(message.id, seeded.messageId));

/** What an edit does: the same id, new text, a new time. */
const rewriteSource = async (seeded: Scene, text: string): Promise<void> => {
  await deleteSource(seeded);
  await seedMessageText(
    seeded.chatId,
    text,
    new Date(Date.now() + 1000),
    seeded.messageId
  );
};

const textsOf = async (seeded: Scene): Promise<string[]> =>
  (await readFacts(seeded.memoryId)).map(({ text }) => text);

describe("a lost source", () => {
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

  it("tells gone from rewritten, only for chat facts of this chat", async () => {
    const seeded = await scene();
    const otherChatId = await seedChatOfProject(
      seeded.userId,
      seeded.projectId
    );
    await seedSourced(seeded, "rewritten");
    await seedFact({
      memoryId: seeded.memoryId,
      text: "gone",
      sourceChatId: seeded.chatId,
      sourceMessageId: seeded.chatId,
    });
    await seedFact({
      memoryId: seeded.memoryId,
      text: "other chat",
      sourceChatId: otherChatId,
      sourceMessageId: otherChatId,
    });
    await seedFact({
      memoryId: seeded.memoryId,
      text: "the user's",
      origin: "user",
      sourceChatId: seeded.chatId,
      sourceMessageId: seeded.chatId,
    });
    await rewriteSource(seeded, "Rewritten");

    const facts = await listFacts(seeded.memoryId, seeded.chatId);

    expect(facts.map((fact) => [fact.text, fact.lostSource])).toEqual([
      ["rewritten", "rewritten"],
      ["gone", "gone"],
      ["other chat", null],
      ["the user's", null],
    ]);
  });

  it("deletes a fact whose message is gone, with the mark and no model", async () => {
    const seeded = await scene();
    await seedSourced(seeded, "gone");
    await deleteSource(seeded);

    await pass(seeded);

    expect(deps.extract).not.toHaveBeenCalled();
    expect(await textsOf(seeded)).toEqual([]);
    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
  });

  it("reads a short rewritten message and lets the model add it again", async () => {
    const seeded = await scene();
    await seedSourced(seeded, "Due on 20 January");
    await rewriteSource(seeded, "due 25 Jan");

    await pass(
      seeded,
      undefined,
      modelAnswer([addition(seeded.messageId, "Due on 25 January")])
    );

    expect(deps.extract.mock.calls[0]?.[0].facts).toEqual([]);
    expect(await textsOf(seeded)).toEqual(["Due on 25 January"]);
  });

  it("does not count a lost fact toward the limit or duplicates", async () => {
    const seeded = await scene();
    for (let index = 0; index < 39; index += 1) {
      await seedFact({ memoryId: seeded.memoryId, text: `Fact ${index}` });
    }
    await seedSourced(seeded, "Restated");
    await rewriteSource(seeded, "Restated, and nothing else changed");

    await pass(
      seeded,
      undefined,
      modelAnswer([addition(seeded.messageId, "Restated")])
    );

    const texts = await textsOf(seeded);
    expect(texts).toHaveLength(40);
    expect(texts.filter((text) => text === "Restated")).toHaveLength(1);
  });

  it("keeps a fact the user took over during the pass", async () => {
    const seeded = await scene();
    const factId = await seedSourced(seeded, "Mine now");
    await rewriteSource(seeded, "Something else entirely");

    await pass(
      seeded,
      () =>
        db
          .update(memoryFact)
          .set({ origin: "user" })
          .where(eq(memoryFact.id, factId)),
      modelAnswer([])
    );

    expect(await textsOf(seeded)).toEqual(["Mine now"]);
    const state = await readState(seeded.chatId, seeded.memoryId);
    expect(state).toMatchObject({ processedThrough: null, attempts: 1 });
    expect(state?.dueAt?.getTime()).toBeGreaterThan(minutesAgo(0).getTime());
  });
});
