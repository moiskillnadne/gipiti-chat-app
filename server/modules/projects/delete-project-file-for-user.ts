import { db } from "@/server/db/connection";
import {
  deleteProjectFileWithUpload,
  getProjectFileOfProject,
} from "@/server/modules/projects/queries/project-files-of-upload";

export type DeleteProjectFileResult =
  | { status: "deleted" }
  /** No such file in that project of the user: nothing was deleted. */
  | { status: "file_not_found" };

/**
 * Deletes a project file: the row goes (and the upload row it came from, so
 * the upload cannot be attached again) and the blob is queued. The hourly cron
 * deletes it, once it has seen that nothing else refers to it.
 */
export const deleteProjectFileForUser = async ({
  userId,
  projectId,
  fileId,
}: {
  userId: string;
  projectId: string;
  fileId: string;
}): Promise<DeleteProjectFileResult> => {
  const file = await db.transaction(async (tx) => {
    const found = await getProjectFileOfProject(
      { fileId, projectId, userId },
      tx
    );
    if (found) {
      await deleteProjectFileWithUpload(found, tx);
    }

    return found;
  });
  if (!file) {
    return { status: "file_not_found" };
  }

  return { status: "deleted" };
};
