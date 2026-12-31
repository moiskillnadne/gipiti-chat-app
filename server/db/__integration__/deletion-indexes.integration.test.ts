import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

describe("foreign keys on chats and messages", () => {
  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("each has an index that starts with its column", async () => {
    // Act: a deleted row is looked up in every referencing table.
    const unindexed = await db.execute(sql`
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.contype = 'f'
        AND c.confrelid IN ('"Chat"'::regclass, '"Message_v2"'::regclass)
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
        )
    `);

    // Assert
    expect([...unindexed]).toEqual([]);
  });
});
