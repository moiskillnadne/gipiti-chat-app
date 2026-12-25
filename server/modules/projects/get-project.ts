import {
  getProjectWithStats,
  type ProjectWithStats,
} from "@/server/modules/projects/queries/project-with-stats";

export type GetProjectResult =
  | { status: "ok"; project: ProjectWithStats }
  /** No such project, or it is another user's: one answer for both. */
  | { status: "project_not_found" };

export const getProject = async ({
  userId,
  projectId,
}: {
  userId: string;
  projectId: string;
}): Promise<GetProjectResult> => {
  const found = await getProjectWithStats({ projectId, userId });

  return found
    ? { status: "ok", project: found }
    : { status: "project_not_found" };
};
