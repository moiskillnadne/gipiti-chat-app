import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { chat, type Project, project } from "@/server/db/schema";

export type ProjectWithStats = Project & {
  chatCount: number;
  fileCount: number;
  /** The newest message time of its chats; null when no chat has one. */
  lastChatAt: Date | null;
};

// The outer columns are written out: in a single-table select Drizzle renders
// `${project.id}` as a bare "id", which a subquery would read as its own.
const OWN_CHATS = sql.raw(
  '"Chat" WHERE "Chat"."project_id" = "Project"."id" AND "Chat"."userId" = "Project"."user_id"'
);
const OWN_FILES = sql.raw(
  '"ProjectFile" WHERE "ProjectFile"."project_id" = "Project"."id" AND "ProjectFile"."user_id" = "Project"."user_id"'
);

const projectWithStatsColumns = {
  ...getTableColumns(project),
  chatCount: sql<number>`(SELECT count(*)::int FROM ${OWN_CHATS})`,
  fileCount: sql<number>`(SELECT count(*)::int FROM ${OWN_FILES})`,
  lastChatAt:
    sql<Date | null>`(SELECT max("Chat"."last_message_at") FROM ${OWN_CHATS})`.mapWith(
      chat.lastMessageAt
    ),
};

/**
 * The user's active or archived projects with their counts, in one statement.
 * Most recently changed first, as the legacy list; the id breaks ties.
 */
export const listProjectsWithStats = async (
  { userId, isArchived }: { userId: string; isArchived: boolean },
  executor: DatabaseExecutor = db
): Promise<ProjectWithStats[]> =>
  await executor
    .select(projectWithStatsColumns)
    .from(project)
    .where(
      and(
        eq(project.userId, userId),
        isArchived ? isNotNull(project.archivedAt) : isNull(project.archivedAt)
      )
    )
    .orderBy(desc(project.updatedAt), asc(project.id));

/** One project with its counts, only when it belongs to the user. */
export const getProjectWithStats = async (
  { projectId, userId }: { projectId: string; userId: string },
  executor: DatabaseExecutor = db
): Promise<ProjectWithStats | null> => {
  const [row] = await executor
    .select(projectWithStatsColumns)
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.userId, userId)))
    .limit(1);

  return row ?? null;
};
