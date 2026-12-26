import { and, desc, eq, max, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { apiKey, chat, transaction } from "@/server/db/schema";
import { MOSCOW_OFFSET_HOURS } from "@/server/modules/billing/moscow-month";
import {
  debitType,
  isSearchDebit,
  type MonthDebitsFilter,
  monthDebitsCondition,
  spentMinor,
} from "@/server/modules/billing/queries/spending-debits";

export type SpendingItemKind = "chat" | "api_key";

export type SpendingDayItemRow = {
  /** `YYYY-MM-DD` by Moscow time. */
  date: string;
  kind: SpendingItemKind;
  /** Null for the debits of deleted chats, or of deleted keys. */
  id: string | null;
  title: string | null;
  /** Of the latest non-search debit. */
  modelId: string | null;
  amountMinor: number;
  messages: number;
  images: number;
  videos: number;
  searches: number;
  requests: number;
  lastAt: Date;
};

const countOfType = (type: string) =>
  sql<number>`count(*) filter (where ${debitType} = ${type})`.mapWith(Number);

/**
 * One row per chat or API key per Moscow day, newest day first and, inside a
 * day, newest activity first. Postgres groups them: a month of a heavy API
 * user is tens of thousands of debits.
 *
 * Exported before it runs so a test can ask the planner about it.
 */
export const buildSpendingDayItemsQuery = (
  { limit, ...filter }: MonthDebitsFilter & { limit: number },
  executor: DatabaseExecutor = db
) => {
  const isApi = sql`${debitType} = 'api'`;
  const lastAt = max(transaction.createdAt);

  return (
    executor
      .select({
        date: sql<string>`to_char(${transaction.createdAt} + interval '${sql.raw(String(MOSCOW_OFFSET_HOURS))} hours', 'YYYY-MM-DD')`,
        kind: sql<SpendingItemKind>`case when ${isApi} then 'api_key' else 'chat' end`,
        id: sql<
          string | null
        >`case when ${isApi} then ${apiKey.id} else ${chat.id} end`,
        title: sql<
          string | null
        >`case when ${isApi} then ${apiKey.name} else ${chat.title} end`,
        modelId: sql<
          string | null
        >`(array_agg(${transaction.modelId} order by ${transaction.createdAt} desc, ${transaction.id} desc)
          filter (where ${transaction.modelId} is not null and not ${isSearchDebit}))[1]`,
        amountMinor: spentMinor,
        messages: countOfType("text"),
        images: countOfType("image"),
        videos: countOfType("video"),
        searches: countOfType("search"),
        requests: countOfType("api"),
        lastAt: sql<Date>`${lastAt}`.mapWith(transaction.createdAt),
      })
      .from(transaction)
      // Titles come only from the caller's own chats and keys.
      .leftJoin(
        chat,
        and(
          eq(transaction.chatId, chat.id),
          eq(chat.userId, transaction.userId)
        )
      )
      .leftJoin(
        apiKey,
        and(
          eq(transaction.apiKeyId, apiKey.id),
          eq(apiKey.userId, transaction.userId)
        )
      )
      .where(monthDebitsCondition(filter))
      // By position: the expressions hold parameters, which would not match.
      .groupBy(sql`1`, sql`2`, sql`3`, sql`4`)
      .orderBy(sql`1 desc`, desc(lastAt), sql`3`)
      .limit(limit)
  );
};

export const listSpendingDayItems = (
  args: MonthDebitsFilter & { limit: number },
  executor: DatabaseExecutor = db
): Promise<SpendingDayItemRow[]> => buildSpendingDayItemsQuery(args, executor);
