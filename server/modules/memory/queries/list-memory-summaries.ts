import { sql } from "drizzle-orm";

import { db } from "@/server/db/connection";

export type MemorySummaryRow = {
  /** Null is the account memory. */
  projectId: string | null;
  isEnabled: boolean;
  factCount: number;
};

/**
 * The account memory first, then every project that is not archived, most
 * recently changed first (as `GET /projects`), in one statement. No `Memory`
 * row means enabled and empty.
 */
export const listMemorySummaries = async (
  userId: string
): Promise<MemorySummaryRow[]> => [
  ...(await db.execute<MemorySummaryRow>(sql`
    SELECT "projectId", "isEnabled", "factCount"
    FROM (
      SELECT NULL::uuid AS "projectId",
        COALESCE(bool_and("Memory"."is_enabled"), true) AS "isEnabled",
        count("MemoryFact"."id")::int AS "factCount",
        NULL::timestamp AS "changedAt"
      FROM "Memory"
      LEFT JOIN "MemoryFact" ON "MemoryFact"."memory_id" = "Memory"."id"
      WHERE "Memory"."user_id" = ${userId} AND "Memory"."project_id" IS NULL
      UNION ALL
      SELECT "Project"."id",
        COALESCE("Memory"."is_enabled", true),
        count("MemoryFact"."id")::int,
        "Project"."updated_at"
      FROM "Project"
      LEFT JOIN "Memory" ON "Memory"."project_id" = "Project"."id"
        AND "Memory"."user_id" = "Project"."user_id"
      LEFT JOIN "MemoryFact" ON "MemoryFact"."memory_id" = "Memory"."id"
      WHERE "Project"."user_id" = ${userId}
        AND "Project"."archived_at" IS NULL
      GROUP BY "Project"."id", "Memory"."is_enabled"
    ) AS "summary"
    ORDER BY "changedAt" DESC NULLS FIRST, "projectId"
  `)),
];
