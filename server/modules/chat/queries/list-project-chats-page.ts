import {
  and,
  desc,
  eq,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import type { ChatPagePosition } from "@/server/modules/chat/queries/list-chats-page";
import { withBoundModels } from "@/server/modules/chat/with-bound-models";

const TEXT_FORMAT = "YYYY-MM-DD HH24:MI:SS.US";

/**
 * The position of a chat with no `last_message_at`. Such a chat should not
 * exist, but `DESC` puts nulls first, so it takes a time later than any other.
 */
export const NO_MESSAGE_TIME_TEXT = "9999-12-31 23:59:59.999999";

export type ProjectChatPageRow = {
  id: string;
  title: string;
  createdAt: Date;
  projectId: string | null;
  lastMessageAt: Date | null;
  /** The model the chat is bound to. */
  modelId?: string | null;
  /** The database's text for `last_message_at`, with its microseconds. */
  positionText: string;
};

export type ProjectChatPage = { rows: ProjectChatPageRow[]; hasMore: boolean };

export type ProjectChatPageArgs = {
  userId: string;
  projectId: string;
  limit: number;
  after: ChatPagePosition | null;
};

/** The rows strictly after a position, in `DESC NULLS FIRST` order. */
const isAfterPosition = ({
  createdAt: time,
  id,
}: ChatPagePosition): SQL | undefined =>
  time === NO_MESSAGE_TIME_TEXT
    ? or(
        and(isNull(chat.lastMessageAt), lt(chat.id, id)),
        isNotNull(chat.lastMessageAt)
      )
    : and(
        lte(chat.lastMessageAt, sql`${time}::timestamp`),
        sql`(${chat.lastMessageAt}, ${chat.id}) < (${time}::timestamp, ${id}::uuid)`
      );

/**
 * One page of a project's chats by last activity, by keyset over
 * `chat_project_last_message_idx`; the order repeats the index, nulls first.
 * Exported so a test can ask the planner about it.
 */
export const buildProjectChatPageQuery = (
  { userId, projectId, limit, after }: ProjectChatPageArgs,
  executor: DatabaseExecutor = db
) =>
  executor
    .select({
      id: chat.id,
      title: chat.title,
      createdAt: chat.createdAt,
      projectId: chat.projectId,
      lastMessageAt: chat.lastMessageAt,
      modelId: chat.modelId,
      positionText: sql<string>`coalesce(to_char(${chat.lastMessageAt}, ${TEXT_FORMAT}), ${NO_MESSAGE_TIME_TEXT})`,
    })
    .from(chat)
    .where(
      and(
        eq(chat.projectId, projectId),
        eq(chat.userId, userId),
        after ? isAfterPosition(after) : undefined
      )
    )
    .orderBy(desc(chat.lastMessageAt), desc(chat.id))
    .limit(limit + 1);

export const listProjectChatsPage = async (
  args: ProjectChatPageArgs,
  executor: DatabaseExecutor = db
): Promise<ProjectChatPage> => {
  const rows = await buildProjectChatPageQuery(args, executor);
  const hasMore = rows.length > args.limit;

  const page = hasMore ? rows.slice(0, args.limit) : rows;

  return { rows: await withBoundModels(page), hasMore };
};
