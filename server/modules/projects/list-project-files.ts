import { getProjectOwnedByUser } from "@/server/modules/projects/queries/get-project-owned-by-user";
import {
  getProjectFilesWithTextStatus,
  type ProjectFileWithTextStatus,
} from "@/server/modules/projects/queries/project-file-texts";

export type ListProjectFilesResult =
  | { status: "ok"; files: ProjectFileWithTextStatus[] }
  /** No such project, or it is another user's: one answer for both. */
  | { status: "project_not_found" };

/** The files of a project of the user, newest first. */
export const listProjectFiles = async ({
  userId,
  projectId,
}: {
  userId: string;
  projectId: string;
}): Promise<ListProjectFilesResult> => {
  const project = await getProjectOwnedByUser({ projectId, userId });
  if (!project) {
    return { status: "project_not_found" };
  }

  return {
    status: "ok",
    files: await getProjectFilesWithTextStatus({ projectId, userId }),
  };
};
