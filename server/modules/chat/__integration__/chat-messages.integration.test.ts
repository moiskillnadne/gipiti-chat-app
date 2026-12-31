import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { decodeCursor, encodeCursor } from "@/server/api/_kit/pagination";
import { db } from "@/server/db/connection";
import { integrationAction, message } from "@/server/db/schema";
import {
  deleteUsers,
  seedChat,
  seedMessage,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { listMessages } from "@/server/modules/chat/list-messages";
import { buildMessagePageQuery } from "@/server/modules/chat/queries/list-messages-page";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const RANGE_ON_CREATED_AT_PATTERN = /Index Cond:.*"createdAt" <=/;

const createdUserIds: string[] = [];

const seedTestChat = async (): Promise<{ userId: string; chatId: string }> => {
  const userId = await seedUser();
  createdUserIds.push(userId);
  const chatId = await seedChat({ userId, createdAt: "2026-01-01 10:00:00" });

  return { userId, chatId };
};

/** Reads every page the way a client does, through the real cursor codec. */
const walkPages = async ({
  userId,
  chatId,
  limit,
}: {
  userId: string;
  chatId: string;
  limit: number;
}): Promise<string[]> => {
  const ids: string[] = [];
  let cursor: string | null = null;

  do {
    const decoded: ReturnType<typeof decodeCursor> | null =
      cursor === null ? null : decodeCursor(cursor);
    if (decoded?.status === "invalid") {
      throw new Error("the service produced a cursor the codec refuses");
    }
    const page = await listMessages({
      userId,
      chatId,
      limit,
      after: decoded?.position ?? null,
    });
    if (page.status !== "ok") {
      throw new Error(page.status);
    }
    ids.push(...page.messages.map((row) => row.id));
    const last = page.messages.at(-1);
    cursor =
      page.hasMore && last
        ? encodeCursor({ createdAt: last.createdAtText, id: last.id })
        : null;
  } while (cursor !== null);

  return ids;
};

describe("reading the messages of a chat against a real database", () => {
  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it.each([1, 2, 3, 100])(
    "pages over ties by %i with no loss, no repeat and each question before its answer",
    async (limit) => {
      // Arrange: three messages share one time; the question has the highest
      // id, so an order by id alone would put it after its answers.
      const { userId, chatId } = await seedTestChat();
      const tied = "2026-01-02 10:00:00.000001";
      const older = await seedMessage({
        chatId,
        createdAt: "2026-01-02 10:00:00",
        role: "assistant",
      });
      const question = await seedMessage({
        chatId,
        createdAt: tied,
        id: `ffffffff${randomUUID().slice(8)}`,
      });
      const answers = [
        `00000000${randomUUID().slice(8)}`,
        `11111111${randomUUID().slice(8)}`,
      ];
      for (const id of answers) {
        await seedMessage({ chatId, createdAt: tied, role: "assistant", id });
      }
      const newest = await seedMessage({
        chatId,
        createdAt: "2026-01-02 10:00:00.000002",
      });

      // Act
      const ids = await walkPages({ userId, chatId, limit });

      // Assert
      expect(ids).toEqual([newest, answers[1], answers[0], question, older]);
    }
  );

  it("answers chat_not_found for another user's chat and a missing one", async () => {
    const { chatId } = await seedTestChat();
    const { userId: stranger } = await seedTestChat();

    for (const id of [chatId, randomUUID()]) {
      expect(
        await listMessages({
          userId: stranger,
          chatId: id,
          limit: 10,
          after: null,
        })
      ).toEqual({ status: "chat_not_found" });
    }
  });

  it("reads the state of the user's own actions only", async () => {
    // Arrange: a message naming an action of the caller, one of another user,
    // a removed one and junk.
    const { userId, chatId } = await seedTestChat();
    const stranger = await seedTestChat();
    const propose = async (owner: { userId: string; chatId: string }) => {
      const [row] = await db
        .insert(integrationAction)
        .values({
          userId: owner.userId,
          chatId: owner.chatId,
          provider: "linear",
          toolName: "save_issue",
          toolArguments: {},
          status: "succeeded",
          expiresAt: new Date(),
        })
        .returning({ id: integrationAction.id });

      return row.id;
    };
    const own = await propose({ userId, chatId });
    const parts = [own, await propose(stranger), randomUUID(), "not-an-id"].map(
      (actionId) => ({
        type: "tool-callIntegrationTool",
        output: { actionId },
      })
    );
    const messageId = await seedMessage({
      chatId,
      createdAt: "2026-01-02 10:00:00",
      role: "assistant",
    });
    await db.update(message).set({ parts }).where(eq(message.id, messageId));

    // Act
    const page = await listMessages({
      userId,
      chatId,
      limit: 10,
      after: null,
    });

    // Assert
    expect(page).toMatchObject({
      status: "ok",
      actionStates: new Map([[own, "succeeded"]]),
    });
  });

  it("reads a page through the index of the chat's messages", async () => {
    const { chatId } = await seedTestChat();
    const { sql: queryText, params } = buildMessagePageQuery({
      chatId,
      limit: 20,
      after: { createdAt: "2026-01-02 10:00:00.000000", id: randomUUID() },
    }).toSQL();

    // The planner is told not to scan the table, so the answer shows which
    // index it would pick, whatever the size of the test table.
    const plan = await db.$client.begin(async (transaction) => {
      await transaction.unsafe("SET LOCAL enable_seqscan = off");
      const rows = await transaction.unsafe(
        `EXPLAIN ${queryText}`,
        params as string[]
      );

      return rows.map((row) => String(row["QUERY PLAN"])).join("\n");
    });

    expect(plan).toContain("message_v2_chat_created_idx");
    expect(plan).toMatch(RANGE_ON_CREATED_AT_PATTERN);
  });
});
