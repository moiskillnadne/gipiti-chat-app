import {
  and,
  count,
  desc,
  eq,
  isNotNull,
  isNull,
  type SQL,
  sql,
} from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  apiKey,
  chat,
  type Transaction,
  transaction,
} from "@/server/db/schema";
import {
  createdAtText,
  isBeforePosition,
  type KeysetPosition,
} from "@/server/modules/billing/queries/keyset-position";
import { isRealCardCharge } from "@/server/modules/billing/queries/list-card-payments-page";

export type TransactionPageRow = {
  id: string;
  type: Transaction["type"];
  pool: Transaction["pool"];
  currencyCode: string;
  /** Signed minor units: a debit is negative. */
  amount: number;
  subscriptionBalanceAfter: number;
  referenceId: string | null;
  metadata: Transaction["metadata"];
  /** The row passes `isRealCardCharge`. */
  isCardCharge: boolean;
  modelId: string | null;
  description: string | null;
  chatTitle: string | null;
  /** The current name of the API key behind the row; null for a chat row or a deleted key. */
  apiKeyName: string | null;
  createdAt: Date;
  /** The database's own text for `createdAt` (microseconds), for the cursor. */
  createdAtText: string;
};

export type TransactionPage = { rows: TransactionPageRow[]; hasMore: boolean };

/** Which rows a list shows: chat turns only, or API-key traffic only. */
export type TransactionSource = "chat" | "api";

type PageArgs = {
  userId: string;
  limit: number;
  after: KeysetPosition | null;
  /** Absent: every row. */
  source?: TransactionSource;
};

/**
 * The extra condition of a source. `api` is a row made through a key
 * (`api_key_id IS NOT NULL`, which the per-user partial index serves together
 * with `user_id = ?`); `chat` is a spend made in the app: a usage debit with no
 * key. Top-ups, bonuses, refunds and pool resets belong to neither and appear
 * only unfiltered. It only narrows what `user_id` already picked.
 */
const sourceCondition = (
  source: TransactionSource | undefined
): SQL | undefined => {
  if (source === "api") {
    return isNotNull(transaction.apiKeyId);
  }

  return source === "chat"
    ? and(eq(transaction.type, "usage_debit"), isNull(transaction.apiKeyId))
    : undefined;
};

/**
 * One page of a user's transactions, newest first, by keyset on
 * `(createdAt, id)`. Served by `transaction_user_created_idx (user_id,
 * created_at)`; the id only breaks exact ties. The chat title comes from a
 * left join on the chat's primary key, the key's name from one on the key's.
 * Fetches one row more than `limit`.
 *
 * Exported before it runs so a test can ask the planner about it.
 */
export const buildTransactionPageQuery = (
  { userId, limit, after, source }: PageArgs,
  executor: DatabaseExecutor = db
) =>
  executor
    .select({
      id: transaction.id,
      type: transaction.type,
      pool: transaction.pool,
      currencyCode: transaction.currencyCode,
      amount: transaction.amount,
      subscriptionBalanceAfter: transaction.subscriptionBalanceAfter,
      referenceId: transaction.referenceId,
      metadata: transaction.metadata,
      // NULL (a row with no reference) is no charge.
      isCardCharge: sql<boolean>`coalesce(${isRealCardCharge}, false)`.mapWith(
        Boolean
      ),
      modelId: transaction.modelId,
      description: transaction.description,
      chatTitle: chat.title,
      apiKeyName: apiKey.name,
      createdAt: transaction.createdAt,
      createdAtText: createdAtText(transaction.createdAt),
    })
    .from(transaction)
    .leftJoin(chat, eq(transaction.chatId, chat.id))
    // The key's user is matched too: a name can only come from the caller's own key
    .leftJoin(
      apiKey,
      and(
        eq(transaction.apiKeyId, apiKey.id),
        eq(apiKey.userId, transaction.userId)
      )
    )
    .where(
      and(
        eq(transaction.userId, userId),
        isBeforePosition(transaction.createdAt, transaction.id, after),
        sourceCondition(source)
      )
    )
    .orderBy(desc(transaction.createdAt), desc(transaction.id))
    .limit(limit + 1);

export const listTransactionsPage = async (
  args: PageArgs,
  executor: DatabaseExecutor = db
): Promise<TransactionPage> => {
  const rows = await buildTransactionPageQuery(args, executor);
  const hasMore = rows.length > args.limit;

  return { rows: hasMore ? rows.slice(0, args.limit) : rows, hasMore };
};

/**
 * The count query before it runs; exported so a test can ask the planner about
 * it. `count(*)` over `user_id = ?` is answered by an index-only scan.
 */
export const buildCountUserTransactionsQuery = (
  userId: string,
  executor: DatabaseExecutor = db,
  source?: TransactionSource
) =>
  executor
    .select({ total: count() })
    .from(transaction)
    .where(and(eq(transaction.userId, userId), sourceCondition(source)));

/** How many transactions the user has (of the source, if named), whatever the page. */
export const countUserTransactions = async (
  userId: string,
  executor: DatabaseExecutor = db,
  source?: TransactionSource
): Promise<number> => {
  const [row] = await buildCountUserTransactionsQuery(userId, executor, source);

  return row?.total ?? 0;
};
