/** What the queries of a month's spend share. */
import { and, eq, gte, inArray, lt, type SQL, sql } from "drizzle-orm";

import { transaction } from "@/server/db/schema";
import type { InstantRange } from "@/server/modules/billing/moscow-month";
import {
  type ChatDebitKind,
  GENERATION_REFERENCE_TYPE,
  IMAGE_DESCRIPTION,
  SEARCH_MODEL_IDS,
  VIDEO_DESCRIPTION,
} from "@/server/modules/billing/usage-debit-kind";

export type SpendingType = ChatDebitKind | "api";

export type MonthDebitsFilter = { userId: string; range: InstantRange };

/**
 * One user's usage debits of one month, as a range on the second column of
 * `transaction_user_created_idx (user_id, created_at)`.
 */
export const monthDebitsCondition = ({
  userId,
  range,
}: MonthDebitsFilter): SQL | undefined =>
  and(
    eq(transaction.userId, userId),
    gte(transaction.createdAt, range.from),
    lt(transaction.createdAt, range.to),
    eq(transaction.type, "usage_debit"),
    // A charge floored to nothing is not spend.
    lt(transaction.amount, 0)
  );

export const isSearchDebit: SQL = inArray(transaction.modelId, [
  ...SEARCH_MODEL_IDS,
]);

/**
 * `classifyChatDebit` in SQL, with API traffic decided first. A key that was
 * deleted leaves `api_key_id` null, so the generation reference counts too.
 */
export const debitType: SQL<SpendingType> = sql<SpendingType>`case
  when ${transaction.apiKeyId} is not null
    or ${transaction.referenceType} = ${GENERATION_REFERENCE_TYPE} then 'api'
  when ${isSearchDebit} then 'search'
  when ${transaction.description} = ${IMAGE_DESCRIPTION} then 'image'
  when ${transaction.description} = ${VIDEO_DESCRIPTION} then 'video'
  else 'text'
end`;

/** Debits are stored negative. A `bigint` sum comes back as text. */
export const spentMinor: SQL<number> =
  sql<number>`-sum(${transaction.amount})`.mapWith(Number);
