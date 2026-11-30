import { db } from "@/server/db/connection";
import { deleteBlobByUrl } from "@/server/integrations/blob/store";
import {
  deleteProjectFileWithUpload,
  getProjectFileOfProject,
} from "@/server/modules/projects/queries/project-files-of-upload";

export type DeleteProjectFileResult =
  | { status: "deleted" }
  /** No such file in that project of the user: nothing was deleted. */
  | { status: "file_not_found" };

/**
 * Deletes a project file, as the legacy route does: the row goes (and the
 * upload row it came from, so the upload cannot be attached again), then the
 * blob is deleted on a best-effort basis. A blob the store refuses to delete
 * is logged and stays; the file is gone for the user either way.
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

  try {
    await deleteBlobByUrl(file.blobUrl);
  } catch (error) {
    console.error(`[projects] blob of file ${fileId} was not deleted:`, error);
  }

  return { status: "deleted" };
};
