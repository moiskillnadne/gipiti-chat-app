import { and, eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { project, projectFile } from "@/server/db/schema";
import {
  queueBlobDeletions,
  queueWithoutBlocking,
} from "@/server/modules/uploads/queries/blob-deletions";

/**
 * Queues the files of a project of this user for deletion. Call it in the
 * transaction that deletes the project, before the delete: the lock on the
 * project keeps a file from being attached in between.
 */
export const queueProjectBlobs = async (
  { projectId, userId }: { projectId: string; userId: string },
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.userId, userId)))
    .for("update");
  await queueWithoutBlocking(executor, async (savepoint) => {
    const files = await savepoint
      .select({ url: projectFile.blobUrl })
      .from(projectFile)
      .where(
        and(
          eq(projectFile.projectId, projectId),
          eq(projectFile.userId, userId)
        )
      );

    await queueBlobDeletions(
      files.map(({ url }) => ({ userId, url, isProjectFile: true })),
      savepoint
    );
  });
};
