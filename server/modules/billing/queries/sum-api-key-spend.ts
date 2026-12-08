import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import { transaction } from "@/server/db/schema";

type SumApiKeySpendInput = {
  keyIds: readonly string[];
  /** Only debits made at or after this instant count. */
  since: Date;
};

/**
 * What each key has spent since `since`, in minor units of the owner's balance
 * currency: the sum of its `usage_debit` rows (stored negative). Every
 * requested key is in the result, with 0 when it has no rows. One grouped
 * query over the partial index on `api_key_id`.
 */
export const sumApiKeySpendSince = async (
  { keyIds, since }: SumApiKeySpendInput,
  executor: DatabaseExecutor = db
): Promise<Map<string, number>> => {
  const spentByKeyId = new Map<string, number>(
    keyIds.map((keyId) => [keyId, 0])
  );
  if (keyIds.length === 0) {
    return spentByKeyId;
  }

  const rows = await executor
    .select({
      apiKeyId: transaction.apiKeyId,
      spentMinor: sql<string>`-sum(${transaction.amount})`,
    })
    .from(transaction)
    .where(
      and(
        // `= ANY(...)` implies `api_key_id IS NOT NULL`, so the partial index applies.
        inArray(transaction.apiKeyId, [...keyIds]),
        eq(transaction.type, "usage_debit"),
        gte(transaction.createdAt, since)
      )
    )
    .groupBy(transaction.apiKeyId);

  for (const { apiKeyId, spentMinor } of rows) {
    if (apiKeyId) {
      // bigint sums come back as text; amounts are far below 2^53.
      spentByKeyId.set(apiKeyId, Number(spentMinor));
    }
  }
  return spentByKeyId;
};
