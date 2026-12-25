import { and, eq, type SQL, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type Project, project } from "@/server/db/schema";

/** The fields a caller may change. A key that is absent is left alone. */
export type ProjectChanges = {
  name?: string;
  description?: string | null;
  swatch?: string | null;
  contextEntries?: string[];
  isDefault?: boolean;
  pinned?: boolean;
  isArchived?: boolean;
};

/** Archiving again keeps the date of the first time. */
const toArchivedAt = (isArchived: boolean, now: Date): SQL | null =>
  isArchived
    ? sql`coalesce(${project.archivedAt}, ${sql.param(now, project.archivedAt)})`
    : null;

/**
 * Writes the changes and sets `updatedAt`, only on a project of this user.
 * `null` when there is no such project; nothing is written then.
 */
export const updateProjectOwnedByUser = async (
  {
    projectId,
    userId,
    changes,
  }: { projectId: string; userId: string; changes: ProjectChanges },
  executor: DatabaseExecutor = db
): Promise<Project | null> => {
  const { isArchived, ...columns } = changes;
  const now = new Date();
  const [updated] = await executor
    .update(project)
    .set({
      ...columns,
      ...(isArchived === undefined
        ? {}
        : { archivedAt: toArchivedAt(isArchived, now) }),
      updatedAt: now,
    })
    .where(and(eq(project.id, projectId), eq(project.userId, userId)))
    .returning();

  return updated ?? null;
};
