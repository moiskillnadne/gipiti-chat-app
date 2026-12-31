import { and, desc, eq, lte, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { message } from "@/server/db/schema";

/** The cursor's text for `createdAt`, with its microseconds (see `list-chats-page.ts`). */
const CREATED_AT_TEXT_FORMAT = "YYYY-MM-DD HH24:MI:SS.US";

/**
 * Orders messages that share a `createdAt`: the user's message counts as the
 * older one, so a question never comes after its own answer.
 */
const turnRank = sql<number>`(CASE WHEN ${message.role} = 'user' THEN 0 ELSE 1 END)`;

export type MessagePageRow = {
  id: string;
  role: string;
  parts: unknown;
  modelId: string | null;
  createdAt: Date;
  /** The database's text for `createdAt`; what a cursor carries. */
  createdAtText: string;
};

export type MessagePagePosition = { createdAt: string; id: string };

export type MessagePageArgs = {
  chatId: string;
  limit: number;
  after: MessagePagePosition | null;
};

/**
 * The rows strictly older than a position in `(createdAt, rank, id)` order.
 * The rank of the position is read from its row, only within this chat. A row
 * that is gone was deleted together with everything that shares its time, so
 * the fallback then decides nothing.
 */
const isOlderThan = (
  chatId: string,
  { createdAt: time, id }: MessagePagePosition
): SQL | undefined => {
  const positionRank = sql`coalesce((SELECT CASE WHEN "role" = 'user' THEN 0 ELSE 1 END FROM "Message_v2" WHERE "id" = ${id}::uuid AND "chatId" = ${chatId}::uuid), 1)`;

  return and(
    // A range the index `(chatId, createdAt)` can use.
    lte(message.createdAt, sql`${time}::timestamp`),
    sql`(${message.createdAt}, ${turnRank}, ${message.id}) < (${time}::timestamp, ${positionRank}, ${id}::uuid)`
  );
};

/**
 * One page of a chat's messages, newest first, by keyset. The chat's owner is
 * not checked here: the caller asks only about a chat it has found to be the
 * user's own. Fetches one row more than `limit` to know whether a next page
 * exists. Exported so a test can ask the planner about it.
 */
export const buildMessagePageQuery = (
  { chatId, limit, after }: MessagePageArgs,
  executor: DatabaseExecutor = db
) =>
  executor
    .select({
      id: message.id,
      role: message.role,
      parts: message.parts,
      modelId: message.modelId,
      createdAt: message.createdAt,
      createdAtText: sql<string>`to_char(${message.createdAt}, ${CREATED_AT_TEXT_FORMAT})`,
    })
    .from(message)
    .where(
      and(
        eq(message.chatId, chatId),
        after ? isOlderThan(chatId, after) : undefined
      )
    )
    .orderBy(desc(message.createdAt), desc(turnRank), desc(message.id))
    .limit(limit + 1);
