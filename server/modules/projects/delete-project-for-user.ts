import { db } from "@/server/db/connection";
import { deleteProjectOwnedByUser } from "@/server/modules/projects/queries/delete-project-owned-by-user";

export type DeleteProjectResult =
  | { status: "deleted" }
  /** No such project, or it is another user's: nothing was deleted. */
  | { status: "project_not_found" };

/**
 * Deletes a project of the user. The same statement, through the foreign keys,
 * deletes its `ProjectFile` rows (cascade) and keeps its chats with no project
 * (`Chat.project_id` set to null). The files in the blob store are queued and
 * deleted by the hourly cron. The user may be left with no default project, which is allowed.
 */
export const deleteProjectForUser = async ({
  userId,
  projectId,
}: {
  userId: string;
  projectId: string;
}): Promise<DeleteProjectResult> =>
  (await db.transaction(
    async (tx) => await deleteProjectOwnedByUser({ projectId, userId }, tx)
  ))
    ? { status: "deleted" }
    : { status: "project_not_found" };
