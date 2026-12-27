import { sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { chatMemoryState, memory } from "@/server/db/schema";
import { LEASE_MS } from "@/server/modules/memory/memory-config";

export type ClaimedMemory = {
  id: string;
  userId: string;
  projectId: string | null;
  leaseToken: string;
};

/**
 * Takes memories with a due chat and no live lease, the longest waiting first.
 * The unit is the memory, never the chat: two chats of one project read at
 * once would write one fact twice. `NO KEY UPDATE` leaves room for the key
 * share a new state row takes.
 */
export const buildClaimQuery = (now: Date, limit: number) => {
  const nowParam = sql.param(now, chatMemoryState.dueAt);
  const leaseUntil = sql.param(
    new Date(now.getTime() + LEASE_MS),
    memory.leaseUntil
  );

  return sql`
    WITH "due_rows" AS MATERIALIZED (
      -- On its own, so that the due_at index is what finds the work.
      SELECT "memory_id", "due_at"
      FROM "ChatMemoryState"
      WHERE "due_at" IS NOT NULL AND "due_at" <= ${nowParam}
    ),
    "claimed" AS (
      SELECT "Memory"."id", "due"."oldest"
      FROM "Memory"
      JOIN (
        SELECT "memory_id", min("due_at") AS "oldest"
        FROM "due_rows"
        GROUP BY "memory_id"
      ) AS "due" ON "due"."memory_id" = "Memory"."id"
      WHERE "Memory"."lease_until" IS NULL OR "Memory"."lease_until" <= ${nowParam}
      ORDER BY "due"."oldest"
      LIMIT ${limit}
      FOR NO KEY UPDATE OF "Memory" SKIP LOCKED
    )
    UPDATE "Memory"
    SET "lease_token" = gen_random_uuid(), "lease_until" = ${leaseUntil}
    FROM "claimed"
    WHERE "Memory"."id" = "claimed"."id"
    RETURNING "Memory"."id", "Memory"."user_id" AS "userId",
      "Memory"."project_id" AS "projectId", "Memory"."lease_token" AS "leaseToken",
      extract(epoch FROM "claimed"."oldest")::float8 AS "dueEpoch"
  `;
};

/** The claims, the longest waiting first: `RETURNING` keeps no order. */
export const claimMemories = async (
  now: Date,
  limit: number
): Promise<ClaimedMemory[]> => {
  const rows = await db.execute<ClaimedMemory & { dueEpoch: number }>(
    buildClaimQuery(now, limit)
  );
  return [...rows]
    .sort((first, second) => first.dueEpoch - second.dueEpoch)
    .map(({ dueEpoch: _dueEpoch, ...claim }) => claim);
};

/** Gives a memory back, unless another pass has taken it since. */
export const releaseMemory = async ({
  id,
  leaseToken,
}: ClaimedMemory): Promise<void> => {
  await db.execute(
    sql`UPDATE "Memory" SET "lease_token" = NULL, "lease_until" = NULL
        WHERE "id" = ${id} AND "lease_token" = ${leaseToken}`
  );
};
