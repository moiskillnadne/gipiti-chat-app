import { eq, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import { moveChat } from "@/server/modules/chat/move-chat";
import { buildClaimQuery } from "@/server/modules/memory/claim-memories";
import { CLAIMED_MEMORIES_PER_RUN } from "@/server/modules/memory/memory-config";
import { loadPassMessages } from "@/server/modules/memory/queries/load-pass-messages";
import {
  scheduleMessagePass,
  scheduleMovedChatPass,
} from "@/server/modules/memory/schedule-pass";
import { selectTranscript } from "@/server/modules/memory/select-transcript";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

import {
  minutesAgo,
  readMemory,
  readState,
  type Scene,
  seedChatOfProject,
  seedMessageText,
  seedScene,
} from "./seed-memory-data";

const createdUserIds: string[] = [];
const deps = { isEnabledForUser: async () => true };

const scene = async (): Promise<Scene> => {
  const seeded = await seedScene();
  createdUserIds.push(seeded.userId);
  return seeded;
};

describe("scheduling memory passes", () => {
  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(closeDatabaseConnection);

  it("moves due on a new message and keeps where reading starts", async () => {
    const seeded = await scene();
    const chatId = await seedChatOfProject(seeded.userId, seeded.projectId);
    const firstAt = minutesAgo(10);
    const input = { ...seeded, chatId };

    await scheduleMessagePass({ ...input, messageAt: firstAt }, deps);
    await scheduleMessagePass({ ...input, messageAt: new Date() }, deps);

    const state = await readState(chatId, seeded.memoryId);
    expect(state?.readFrom).toEqual(firstAt);
    expect(state?.dueAt?.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
  });

  it("reads a chat moved into a project from its beginning", async () => {
    const seeded = await scene();
    const chatId = await seedChatOfProject(seeded.userId, null);
    await moveChat({
      userId: seeded.userId,
      chatId,
      projectId: seeded.projectId,
    });

    await scheduleMovedChatPass({ userId: seeded.userId, chatId }, deps);

    const state = await readState(chatId, seeded.memoryId);
    expect(state).toMatchObject({ readFrom: null, processedThrough: null });
    expect(state?.dueAt).toBeInstanceOf(Date);
  });

  it("keeps the mark of a chat that comes back", async () => {
    const seeded = await scene();
    await db.execute(
      sql`UPDATE "ChatMemoryState" SET "processed_through" = ${seeded.messageAt.toISOString()}::timestamp
          WHERE "chat_id" = ${seeded.chatId}`
    );

    await scheduleMovedChatPass(seeded, deps);

    expect(await readState(seeded.chatId, seeded.memoryId)).toMatchObject({
      processedThrough: seeded.messageAt,
    });
  });

  it("does not schedule a moved image chat", async () => {
    const seeded = await scene();
    const chatId = await seedChatOfProject(seeded.userId, seeded.projectId);
    await db
      .update(chat)
      .set({ modelId: "flux-2-max" })
      .where(eq(chat.id, chatId));

    await scheduleMovedChatPass({ userId: seeded.userId, chatId }, deps);

    expect(await readState(chatId, seeded.memoryId)).toBeUndefined();
  });

  it("clears due when disabled and schedules nothing meanwhile", async () => {
    const seeded = await scene();

    await setMemoryEnabled(seeded, false);
    await scheduleMessagePass({ ...seeded, messageAt: new Date() }, deps);

    expect((await readState(seeded.chatId, seeded.memoryId))?.dueAt).toBeNull();
  });

  it("never reads what was written while it was off", async () => {
    const seeded = await scene();
    await setMemoryEnabled(seeded, false);
    const otherChatId = await seedChatOfProject(seeded.userId, null);
    await seedMessageText(otherChatId, "Written while off", minutesAgo(5));
    await setMemoryEnabled(seeded, true);
    await seedMessageText(
      otherChatId,
      "Written after",
      new Date(Date.now() + 1000)
    );

    // A chat with no row, moved in: it would be read from the beginning.
    await moveChat({
      userId: seeded.userId,
      chatId: otherChatId,
      projectId: seeded.projectId,
    });
    const memory = await readMemory(seeded.memoryId);
    const { messages } = await loadPassMessages({
      chatId: otherChatId,
      processedThrough: null,
      readFrom: memory?.readFrom ?? null,
    });
    const { lines } = selectTranscript({
      messages,
      processedThrough: null,
      readFrom: memory?.readFrom ?? null,
    });

    expect(lines.map((line) => line.text)).toEqual(["Written after"]);
  });

  it("claims due memories through the due_at index", async () => {
    const connection = await db.$client.reserve();
    try {
      await connection.unsafe("BEGIN");
      await connection.unsafe("SET LOCAL enable_seqscan = off");
      const { sql: text, params } = new PgDialect().sqlToQuery(
        buildClaimQuery(new Date(), CLAIMED_MEMORIES_PER_RUN)
      );
      const rows = await connection.unsafe(
        `EXPLAIN ${text}`,
        params as string[]
      );

      expect(rows.map((row) => row["QUERY PLAN"]).join("\n")).toContain(
        "chat_memory_state_due_idx"
      );
    } finally {
      await connection.unsafe("ROLLBACK");
      connection.release();
    }
  });
});
