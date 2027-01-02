import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat, message, user } from "@/server/db/schema";
import { lastUserMessageQuery } from "@/server/modules/lifecycle-emails/queries/facts";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";
import { seedAccount } from "./letters-fixtures";

describe("the job's reads of the big tables", () => {
  let userId: string;

  beforeAll(async () => {
    await resetMoneyTables();
    userId = await seedAccount({ lastMessageAt: new Date("2027-03-01") });
    // 200 other accounts, 10 chats each, 5 messages in a chat.
    await db.execute(sql`
      INSERT INTO ${user} ("email")
      SELECT 'plan-' || n || '@example.test' FROM generate_series(1, 200) n
    `);
    await db.execute(sql`
      INSERT INTO ${chat} ("userId", "title", "createdAt")
      SELECT "id", 'chat', now() FROM ${user}, generate_series(1, 10)
    `);
    await db.execute(sql`
      INSERT INTO ${message} ("chatId", "role", "parts", "attachments", "createdAt")
      SELECT "id", CASE WHEN n % 2 = 0 THEN 'user' ELSE 'assistant' END,
        '[]', '[]', now() - n * interval '1 minute'
      FROM ${chat}, generate_series(1, 5) n
    `);
    await db.execute(sql`ANALYZE ${user}, ${chat}, ${message}`);
  }, 60_000);

  afterAll(async () => {
    await resetMoneyTables();
    await closeDatabaseConnection();
  });

  it("reads the last message of a user through the indexes", async () => {
    const query = lastUserMessageQuery(userId).toSQL();

    const rows = await db.$client.unsafe(
      `EXPLAIN ${query.sql}`,
      query.params as string[]
    );
    const plan = rows.map((row) => String(row["QUERY PLAN"])).join("\n");

    expect(plan).toContain("message_v2_chat_created_idx");
    expect(plan).toContain("chat_user_created_idx");
    expect(plan).not.toContain('Seq Scan on "Message_v2"');
    expect(plan).not.toContain('"Transaction"');
  });
});
