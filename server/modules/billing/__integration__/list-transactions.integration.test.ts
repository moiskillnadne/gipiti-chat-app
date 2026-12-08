import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "@/server/api/_kit/pagination";
import { db } from "@/server/db/connection";
import { apiKey } from "@/server/db/schema";
import { listTransactions } from "@/server/modules/billing/list-transactions";
import {
  buildCountUserTransactionsQuery,
  buildTransactionPageQuery,
  countUserTransactions,
} from "@/server/modules/billing/queries/list-transactions-page";
import { seedChat } from "@/server/modules/chat/__integration__/seed-chat-data";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import { seedTransaction } from "./seed-billing-data";

const RANGE_ON_CREATED_AT_PATTERN = /Index Cond:.*created_at <=/;

/** Reads a whole list the way a client does: every cursor goes through the real codec. */
const walkPages = async ({
  userId,
  limit,
  firstCursor = null,
}: {
  userId: string;
  limit: number;
  firstCursor?: string | null;
}): Promise<{ ids: string[][]; totals: number[] }> => {
  const ids: string[][] = [];
  const totals: number[] = [];
  let cursor = firstCursor;

  do {
    const decoded = cursor === null ? null : decodeCursor(cursor);
    if (decoded?.status === "invalid") {
      throw new Error("the service produced a cursor the codec refuses");
    }

    const page = await listTransactions({
      userId,
      limit,
      after: decoded?.position ?? null,
    });
    ids.push(page.transactions.map((row) => row.id));
    totals.push(page.totalCount);

    const last = page.transactions.at(-1);
    cursor =
      page.hasMore && last
        ? encodeCursor({ createdAt: last.createdAtText, id: last.id })
        : null;
  } while (cursor !== null);

  return { ids, totals };
};

const explain = async (queryText: string, params: unknown[]) =>
  await db.$client.begin(async (transaction) => {
    // The planner is told not to scan the table, so the answer shows which
    // index it would pick, whatever the size of the test table.
    await transaction.unsafe("SET LOCAL enable_seqscan = off");
    const rows = await transaction.unsafe(
      `EXPLAIN ${queryText}`,
      params as string[]
    );

    return rows.map((row) => String(row["QUERY PLAN"])).join("\n");
  });

describe("listing transactions by cursor against a real database", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("walks three pages newest first with no gap and no repeat, over equal and microsecond-apart timestamps", async () => {
    // Arrange: two rows share a timestamp exactly, two differ by one microsecond
    const userId = await seedUserWithBalance();
    const stamps = [
      "2026-01-01 10:00:00",
      "2026-01-02 10:00:00",
      "2026-01-03 10:00:00",
      "2026-01-03 10:00:00",
      "2026-01-04 10:00:00.000001",
      "2026-01-04 10:00:00.000002",
      "2026-01-05 10:00:00",
    ];
    const seededIds: string[] = [];
    for (const createdAt of stamps) {
      seededIds.push(await seedTransaction({ userId, createdAt }));
    }
    const expectedOrder = (
      await db.$client`SELECT id FROM "Transaction" WHERE user_id = ${userId} ORDER BY created_at DESC, id DESC`
    ).map((row) => String(row.id));

    // Act
    const { ids, totals } = await walkPages({ userId, limit: 3 });

    // Assert
    expect(ids.map((page) => page.length)).toEqual([3, 3, 1]);
    expect(ids.flat()).toEqual(expectedOrder);
    expect(new Set(ids.flat())).toEqual(new Set(seededIds));
    expect(totals).toEqual([7, 7, 7]);
  });

  it("reports no next page when the list ends exactly at a page boundary", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTransaction({ userId, createdAt: "2026-01-01 10:00:00" });
    await seedTransaction({ userId, createdAt: "2026-01-02 10:00:00" });

    // Act
    const page = await listTransactions({ userId, limit: 2, after: null });

    // Assert
    expect(page.transactions).toHaveLength(2);
    expect(page.hasMore).toBe(false);
  });

  it("counts and lists only the caller's rows, and an empty list for a user without any", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const otherUserId = await seedUserWithBalance();
    await seedTransaction({ userId, createdAt: "2026-01-01 10:00:00" });
    await seedTransaction({ userId, createdAt: "2026-01-02 10:00:00" });
    await seedTransaction({
      userId: otherUserId,
      createdAt: "2026-01-03 10:00:00",
    });
    const idleUserId = await seedUserWithBalance();

    // Act
    const own = await listTransactions({ userId, limit: 20, after: null });
    const idle = await listTransactions({
      userId: idleUserId,
      limit: 20,
      after: null,
    });

    // Assert
    expect(own.totalCount).toBe(2);
    expect(own.transactions).toHaveLength(2);
    expect(await countUserTransactions(otherUserId)).toBe(1);
    expect(idle).toEqual({ transactions: [], hasMore: false, totalCount: 0 });
  });

  it("returns only the caller's rows for a cursor taken from another user's list", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const otherUserId = await seedUserWithBalance();
    const ownIds = [
      await seedTransaction({ userId, createdAt: "2026-01-01 10:00:00" }),
      await seedTransaction({ userId, createdAt: "2026-01-05 10:00:00" }),
    ];
    const foreignId = await seedTransaction({
      userId: otherUserId,
      createdAt: "2026-01-03 10:00:00",
    });
    const foreignCursor = encodeCursor({
      createdAt: "2026-01-03 10:00:00.000000",
      id: foreignId,
    });

    // Act
    const { ids } = await walkPages({
      userId,
      limit: 20,
      firstCursor: foreignCursor,
    });

    // Assert: the position is a time, not a row: only the caller's older row is left
    expect(ids.flat()).toEqual([ownIds[0]]);
  });

  it("carries the chat title of a usage debit, the description of a credit, and the signed amount", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const chatId = await seedChat({
      userId,
      createdAt: "2026-01-01 09:00:00",
      title: "Trip plan",
    });
    await seedTransaction({
      userId,
      createdAt: "2026-01-01 10:00:00",
      chatId,
      modelId: "openai/gpt-5",
      amount: -1250,
    });
    await seedTransaction({
      userId,
      createdAt: "2026-01-02 10:00:00",
      type: "welcome",
      pool: "topup",
      amount: 10_000,
      description: "Welcome bonus",
    });

    // Act
    const page = await listTransactions({ userId, limit: 20, after: null });

    // Assert
    expect(page.transactions).toMatchObject([
      {
        type: "welcome",
        pool: "topup",
        amount: 10_000,
        currencyCode: "RUB",
        description: "Welcome bonus",
        chatTitle: null,
      },
      {
        type: "usage_debit",
        amount: -1250,
        modelId: "openai/gpt-5",
        chatTitle: "Trip plan",
      },
    ]);
  });

  describe("with a source filter", () => {
    const seedKey = async (userId: string, name: string): Promise<string> => {
      const [row] = await db
        .insert(apiKey)
        .values({
          userId,
          name,
          keyHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
          keyPrefix: "sk-gipiti-abcd",
          keyLast4: "wxyz",
        })
        .returning({ id: apiKey.id });

      return row.id;
    };

    /** Two users, each with chat rows and rows made through a key. */
    const seedBothKinds = async () => {
      const userId = await seedUserWithBalance();
      const otherUserId = await seedUserWithBalance();
      const keyId = await seedKey(userId, "Cursor");
      const otherKeyId = await seedKey(otherUserId, "Other");
      const chatIds = [
        await seedTransaction({ userId, createdAt: "2026-01-01 10:00:00" }),
        await seedTransaction({ userId, createdAt: "2026-01-03 10:00:00" }),
      ];
      const apiIds = [
        await seedTransaction({
          userId,
          createdAt: "2026-01-02 10:00:00",
          apiKeyId: keyId,
        }),
        await seedTransaction({
          userId,
          createdAt: "2026-01-04 10:00:00",
          apiKeyId: keyId,
        }),
        await seedTransaction({
          userId,
          createdAt: "2026-01-05 10:00:00",
          apiKeyId: keyId,
        }),
      ];
      await seedTransaction({
        userId: otherUserId,
        createdAt: "2026-01-06 10:00:00",
        apiKeyId: otherKeyId,
      });
      await seedTransaction({
        userId: otherUserId,
        createdAt: "2026-01-06 11:00:00",
      });

      return { userId, keyId, chatIds, apiIds };
    };

    it("returns only the rows of the asked source, each with its own total", async () => {
      // Arrange
      const { userId, chatIds, apiIds } = await seedBothKinds();

      // Act
      const all = await listTransactions({ userId, limit: 20, after: null });
      const chats = await listTransactions({
        userId,
        limit: 20,
        after: null,
        source: "chat",
      });
      const api = await listTransactions({
        userId,
        limit: 20,
        after: null,
        source: "api",
      });

      // Assert
      expect(all.totalCount).toBe(5);
      expect(chats.totalCount).toBe(2);
      expect(chats.transactions.map((row) => row.id).sort()).toEqual(
        [...chatIds].sort()
      );
      expect(api.totalCount).toBe(3);
      expect(api.transactions.map((row) => row.id).sort()).toEqual(
        [...apiIds].sort()
      );
    });

    it("names the key on a row made through it and nothing on a chat row", async () => {
      // Arrange
      const { userId } = await seedBothKinds();

      // Act
      const all = await listTransactions({ userId, limit: 20, after: null });

      // Assert
      const names = all.transactions.map((row) => row.apiKeyName);
      expect(names.filter((name) => name === "Cursor")).toHaveLength(3);
      expect(names.filter((name) => name === null)).toHaveLength(2);
    });

    it("walks pages under a filter with a cursor, the total staying the filtered one", async () => {
      // Arrange
      const { userId, apiIds } = await seedBothKinds();
      const walked: string[] = [];
      const totals: number[] = [];
      let cursor: string | null = null;

      // Act
      do {
        const decoded = cursor === null ? null : decodeCursor(cursor);
        if (decoded?.status === "invalid") {
          throw new Error("the service produced a cursor the codec refuses");
        }
        const page = await listTransactions({
          userId,
          limit: 2,
          after: decoded?.position ?? null,
          source: "api",
        });
        walked.push(...page.transactions.map((row) => row.id));
        totals.push(page.totalCount);
        const last = page.transactions.at(-1);
        cursor =
          page.hasMore && last
            ? encodeCursor({ createdAt: last.createdAtText, id: last.id })
            : null;
      } while (cursor !== null);

      // Assert: newest first (05, 04, 02), two pages, total 3 each time
      expect(walked).toEqual([apiIds[2], apiIds[1], apiIds[0]]);
      expect(totals).toEqual([3, 3]);
    });

    it("keeps the row but loses the name after the key row is deleted", async () => {
      // Arrange
      const { userId, keyId } = await seedBothKinds();

      // Act
      await db.delete(apiKey).where(eq(apiKey.id, keyId));
      const all = await listTransactions({ userId, limit: 20, after: null });
      const api = await listTransactions({
        userId,
        limit: 20,
        after: null,
        source: "api",
      });

      // Assert: ON DELETE SET NULL turns the rows into plain ones with no name
      expect(all.totalCount).toBe(5);
      expect(all.transactions.every((row) => row.apiKeyName === null)).toBe(
        true
      );
      expect(api.totalCount).toBe(0);
    });

    it("plans each variant on an index, never on a table scan", async () => {
      // Arrange
      const { userId } = await seedBothKinds();
      const after = {
        createdAt: "2026-03-02 00:00:00.000001",
        id: "00000000-0000-4000-8000-000000000000",
      };

      // Act
      const plans = await Promise.all(
        (["api", "chat", undefined] as const).map(async (source) => {
          const page = buildTransactionPageQuery({
            userId,
            limit: 20,
            after,
            source,
          }).toSQL();
          const count = buildCountUserTransactionsQuery(
            userId,
            undefined,
            source
          ).toSQL();

          return {
            source,
            page: await explain(page.sql, page.params),
            count: await explain(count.sql, count.params),
          };
        })
      );

      // Assert
      for (const { page, count } of plans) {
        expect(page).toContain("Index");
        expect(count).toContain("Index");
        expect(page).not.toContain("Seq Scan");
        expect(count).not.toContain("Seq Scan");
      }
    });
  });

  it("serves the page from transaction_user_created_idx with a range on created_at", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTransaction({ userId, createdAt: "2026-03-01 10:00:00" });
    const { sql: queryText, params } = buildTransactionPageQuery({
      userId,
      limit: 20,
      after: {
        createdAt: "2026-03-02 00:00:00.000001",
        id: "00000000-0000-4000-8000-000000000000",
      },
    }).toSQL();

    // Act
    const plan = await explain(queryText, params);

    // Assert
    expect(plan).toContain("transaction_user_created_idx");
    expect(plan).toMatch(RANGE_ON_CREATED_AT_PATTERN);
    expect(plan).toContain("Incremental Sort");
  });

  it("counts a user's transactions with an index-only scan, not a table scan", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTransaction({ userId, createdAt: "2026-03-01 10:00:00" });

    // Act
    const { sql: queryText, params } =
      buildCountUserTransactionsQuery(userId).toSQL();
    const plan = await explain(queryText, params);

    // Assert
    expect(plan).toContain(
      "Index Only Scan using transaction_user_created_idx"
    );
  });
});
