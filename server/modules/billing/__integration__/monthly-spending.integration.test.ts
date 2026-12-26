import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { apiKey, chat } from "@/server/db/schema";
import { getMonthlySpending } from "@/server/modules/billing/get-monthly-spending";
import { getMonthlySpendingDays } from "@/server/modules/billing/get-monthly-spending-days";
import {
  type InstantRange,
  parseMoscowMonth,
} from "@/server/modules/billing/moscow-month";
import { buildSpendingDayItemsQuery } from "@/server/modules/billing/queries/list-spending-day-items";
import { buildSpendingByTypeQuery } from "@/server/modules/billing/queries/sum-spending-by-type";
import { seedChat } from "@/server/modules/chat/__integration__/seed-chat-data";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import { seedTransaction } from "./seed-billing-data";

const monthRange = (month: string): InstantRange => {
  const range = parseMoscowMonth(month);
  if (!range) {
    throw new Error(`not a month: ${month}`);
  }

  return range;
};

const MARCH = monthRange("2026-03");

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

const seedTitledChat = (userId: string, title: string): Promise<string> =>
  seedChat({ userId, createdAt: "2026-03-01 09:00:00", title });

/** A debit made through the public API, as `settleApiRequest` writes it. */
const seedApiDebit = ({
  userId,
  apiKeyId,
  createdAt,
  amount,
}: {
  userId: string;
  apiKeyId: string;
  createdAt: string;
  amount: number;
}): Promise<string> =>
  seedTransaction({
    userId,
    apiKeyId,
    createdAt,
    amount,
    modelId: "some-api-model",
    referenceType: "gateway_generation",
    referenceId: randomUUID(),
  });

const read = async (userId: string, range: InstantRange = MARCH) => {
  const [summary, days] = await Promise.all([
    getMonthlySpending({ userId, range }),
    getMonthlySpendingDays({ userId, range }),
  ]);

  return { summary, days };
};

describe("the monthly spend against a real database", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("splits a month by type and by chat or key, and both add up to the total", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const chatId = await seedTitledChat(userId, "Trip plan");
    const keyId = await seedKey(userId, "Cursor");
    const chatDebit = {
      userId,
      chatId,
      createdAt: "2026-03-05 10:00:00",
    };
    await seedTransaction({
      ...chatDebit,
      amount: -1000,
      modelId: "old-model",
    });
    await seedTransaction({
      ...chatDebit,
      createdAt: "2026-03-05 11:00:00",
      amount: -500,
      modelId: "new-model",
    });
    await seedTransaction({
      ...chatDebit,
      createdAt: "2026-03-05 12:00:00",
      amount: -300,
      modelId: "tavily-search",
      description: "Web search",
    });
    await seedTransaction({
      ...chatDebit,
      amount: -700,
      modelId: "image-model",
      description: "Image generation",
    });
    await seedTransaction({
      ...chatDebit,
      amount: -900,
      modelId: "video-model",
      description: "Video generation",
    });
    await seedApiDebit({
      userId,
      apiKeyId: keyId,
      createdAt: "2026-03-05 13:00:00",
      amount: -2000,
    });
    await seedApiDebit({
      userId,
      apiKeyId: keyId,
      createdAt: "2026-03-05 14:00:00",
      amount: -100,
    });

    // Act
    const { summary, days } = await read(userId);

    // Assert
    expect(summary).toEqual({
      currencyCode: "RUB",
      totalMinor: 5500,
      byType: [
        { type: "api", amountMinor: 2100 },
        { type: "text", amountMinor: 1500 },
        { type: "video", amountMinor: 900 },
        { type: "image", amountMinor: 700 },
        { type: "search", amountMinor: 300 },
      ],
      firstMonth: "2026-03",
    });
    expect(days.days).toEqual([
      {
        date: "2026-03-05",
        items: [
          {
            kind: "api_key",
            id: keyId,
            title: "Cursor",
            modelId: "some-api-model",
            amountMinor: 2100,
            messages: 0,
            images: 0,
            videos: 0,
            searches: 0,
            requests: 2,
            lastAt: new Date("2026-03-05T14:00:00.000Z"),
          },
          {
            kind: "chat",
            id: chatId,
            title: "Trip plan",
            modelId: "new-model",
            amountMinor: 3400,
            messages: 2,
            images: 1,
            videos: 1,
            searches: 1,
            requests: 0,
            lastAt: new Date("2026-03-05T12:00:00.000Z"),
          },
        ],
      },
    ]);
    expect(days.isTruncated).toBe(false);
  });

  it("puts debits around the Moscow day and month borders where they belong", async () => {
    // Arrange: stored in UTC; Moscow midnight is 21:00 UTC
    const userId = await seedUserWithBalance();
    const stamps: [string, number][] = [
      ["2026-02-28 20:59:59", -1],
      ["2026-02-28 21:00:01", -2],
      ["2026-03-10 20:59:59", -4],
      ["2026-03-10 21:00:01", -8],
      ["2026-03-31 20:59:59.999999", -16],
      ["2026-03-31 21:00:00", -32],
    ];
    for (const [createdAt, amount] of stamps) {
      await seedTransaction({ userId, createdAt, amount });
    }

    // Act
    const march = await read(userId);
    const february = await read(userId, monthRange("2026-02"));
    const april = await read(userId, monthRange("2026-04"));

    // Assert
    expect(march.summary.totalMinor).toBe(30);
    expect(
      march.days.days.map((day) => [day.date, day.items[0].amountMinor])
    ).toEqual([
      ["2026-03-31", 16],
      ["2026-03-11", 8],
      ["2026-03-10", 4],
      ["2026-03-01", 2],
    ]);
    expect(february.summary.totalMinor).toBe(1);
    expect(february.days.days[0].date).toBe("2026-02-28");
    expect(april.summary.totalMinor).toBe(32);
    expect(april.days.days[0].date).toBe("2026-04-01");
    expect(april.summary.firstMonth).toBe("2026-02");
  });

  it("never shows another user's debits or titles", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const otherUserId = await seedUserWithBalance();
    const otherChatId = await seedTitledChat(otherUserId, "Secret");
    await seedTransaction({
      userId: otherUserId,
      chatId: otherChatId,
      createdAt: "2026-01-05 10:00:00",
    });
    await seedTransaction({
      userId: otherUserId,
      chatId: otherChatId,
      createdAt: "2026-03-05 10:00:00",
    });

    // Act
    const { summary, days } = await read(userId);

    // Assert
    expect(summary).toMatchObject({
      totalMinor: 0,
      byType: [],
      firstMonth: null,
    });
    expect(days.days).toEqual([]);
  });

  it("keeps the spend of deleted chats and keys as one nameless item each", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    const chatIds = [
      await seedTitledChat(userId, "First"),
      await seedTitledChat(userId, "Second"),
    ];
    const keyIds = [
      await seedKey(userId, "Cursor"),
      await seedKey(userId, "Cline"),
    ];
    for (const chatId of chatIds) {
      await seedTransaction({
        userId,
        chatId,
        createdAt: "2026-03-05 10:00:00",
        amount: -100,
      });
    }
    for (const apiKeyId of keyIds) {
      await seedApiDebit({
        userId,
        apiKeyId,
        createdAt: "2026-03-05 11:00:00",
        amount: -250,
      });
      await db.delete(apiKey).where(eq(apiKey.id, apiKeyId));
    }
    for (const chatId of chatIds) {
      await db.delete(chat).where(eq(chat.id, chatId));
    }

    // Act
    const { summary, days } = await read(userId);

    // Assert
    expect(summary.byType).toEqual([
      { type: "api", amountMinor: 500 },
      { type: "text", amountMinor: 200 },
    ]);
    expect(days.days[0].items).toMatchObject([
      {
        kind: "api_key",
        id: null,
        title: null,
        amountMinor: 500,
        requests: 2,
      },
      {
        kind: "chat",
        id: null,
        title: null,
        amountMinor: 200,
        messages: 2,
      },
    ]);
  });

  it("counts usage debits only, not credits, renewals or refunds", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    for (const type of [
      "welcome",
      "topup_purchase",
      "subscription_renewal",
      "refund",
      "adjustment",
      "debt_repayment",
    ] as const) {
      await seedTransaction({
        userId,
        createdAt: "2026-03-05 10:00:00",
        type,
        amount: -1000,
      });
    }

    // Act
    const { summary, days } = await read(userId);

    // Assert
    expect(summary.totalMinor).toBe(0);
    expect(summary.firstMonth).toBeNull();
    expect(days.days).toEqual([]);
  });

  it("keeps the newest 1000 items and says that there are more", async () => {
    // Arrange: 1001 chats, one debit each, a minute apart
    const userId = await seedUserWithBalance();
    await db.$client`
      WITH chats AS (
        INSERT INTO "Chat" ("id", "createdAt", "title", "userId")
        SELECT gen_random_uuid(),
               timestamp '2026-03-01 00:00:00' + n * interval '1 minute',
               'chat ' || n, ${userId}::uuid
        FROM generate_series(1, 1001) AS n
        RETURNING "id", "createdAt", "title"
      )
      INSERT INTO "Transaction"
        ("user_id", "type", "currency_code", "pool", "amount",
         "subscription_balance_after", "topup_balance_after", "chat_id", "created_at")
      SELECT ${userId}::uuid, 'usage_debit', 'RUB', 'topup', -1, 0, 0, "id", "createdAt"
      FROM chats`;

    // Act
    const { days } = await read(userId);
    const titles = days.days.flatMap((day) =>
      day.items.map((item) => item.title)
    );

    // Assert
    expect(days.isTruncated).toBe(true);
    expect(titles).toHaveLength(1000);
    expect(titles[0]).toBe("chat 1001");
    expect(titles.at(-1)).toBe("chat 2");
  });

  it("shows no id or title of another user's chat or key, and keeps the amount", async () => {
    // Arrange: rows of the caller that point at what someone else owns
    const userId = await seedUserWithBalance();
    const otherUserId = await seedUserWithBalance();
    await seedTransaction({
      userId,
      chatId: await seedTitledChat(otherUserId, "Secret chat"),
      createdAt: "2026-03-05 10:00:00",
      amount: -100,
    });
    await seedApiDebit({
      userId,
      apiKeyId: await seedKey(otherUserId, "Secret key"),
      createdAt: "2026-03-05 11:00:00",
      amount: -250,
    });

    // Act
    const { days } = await read(userId);

    // Assert
    expect(days.days[0].items).toMatchObject([
      { kind: "api_key", id: null, title: null, amountMinor: 250 },
      { kind: "chat", id: null, title: null, amountMinor: 100 },
    ]);
  });

  it("ignores debits floored to nothing, also for the first month", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await seedTransaction({
      userId,
      createdAt: "2026-01-05 10:00:00",
      amount: 0,
    });
    await seedTransaction({
      userId,
      createdAt: "2026-03-05 10:00:00",
      amount: 0,
    });

    // Act
    const { summary, days } = await read(userId);

    // Assert
    expect(summary).toMatchObject({
      totalMinor: 0,
      byType: [],
      firstMonth: null,
    });
    expect(days.days).toEqual([]);
  });

  it("reads a heavy month without scanning the whole table", async () => {
    // Arrange: 50 000 debits of the user in one month, over 200 chats and one
    // key, among 200 000 debits of other users
    const userId = await seedUserWithBalance();
    const keyId = await seedKey(userId, "Heavy");
    await db.$client`
      INSERT INTO "Chat" ("id", "createdAt", "title", "userId")
      SELECT gen_random_uuid(), timestamp '2026-03-01', 'chat ' || n, ${userId}::uuid
      FROM generate_series(1, 200) AS n`;
    await db.$client`
      WITH chats AS (
        SELECT "id", row_number() OVER () - 1 AS position
        FROM "Chat" WHERE "userId" = ${userId}::uuid
      )
      INSERT INTO "Transaction"
        ("user_id", "type", "currency_code", "pool", "amount",
         "subscription_balance_after", "topup_balance_after", "chat_id",
         "api_key_id", "created_at")
      SELECT ${userId}::uuid, 'usage_debit', 'RUB', 'topup', -1, 0, 0,
             chats."id",
             CASE WHEN chats."id" IS NULL THEN ${keyId}::uuid END,
             timestamp '2026-03-01' + (n % 30) * interval '1 day'
               + (n % 86400) * interval '1 second'
      FROM generate_series(1, 50000) AS n
      LEFT JOIN chats ON chats.position = n % 400`;
    for (let index = 0; index < 20; index += 1) {
      const otherUserId = await seedUserWithBalance();
      await db.$client`
        INSERT INTO "Transaction"
          ("user_id", "type", "currency_code", "pool", "amount",
           "subscription_balance_after", "topup_balance_after", "created_at")
        SELECT ${otherUserId}::uuid, 'usage_debit', 'RUB', 'topup', -1, 0, 0,
               timestamp '2026-01-01' + (n % 300) * interval '1 day'
        FROM generate_series(1, 10000) AS n`;
    }
    await db.$client`ANALYZE "Transaction"`;
    await db.$client`ANALYZE "Chat"`;
    const queries = [
      buildSpendingByTypeQuery({ userId, range: MARCH }).toSQL(),
      buildSpendingDayItemsQuery({ userId, range: MARCH, limit: 1001 }).toSQL(),
    ];

    for (const { sql: queryText, params } of queries) {
      // Act: the planner's own choice, nothing switched off
      const rows = await db.$client.unsafe(
        `EXPLAIN (ANALYZE) ${queryText}`,
        params as string[]
      );
      const plan = rows.map((row) => String(row["QUERY PLAN"])).join("\n");
      console.info(plan);

      // Assert
      expect(plan).not.toContain('Seq Scan on "Transaction"');
    }
  }, 60_000);
});
