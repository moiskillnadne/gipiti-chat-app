import {
  listProjectsWithStats,
  type ProjectWithStats,
} from "@/server/modules/projects/queries/project-with-stats";

/**
 * The user's active projects, or only the archived ones. A user cannot grow
 * either list large.
 */
export const listProjects = async ({
  userId,
  isArchived,
}: {
  userId: string;
  isArchived: boolean;
}): Promise<ProjectWithStats[]> =>
  await listProjectsWithStats({ userId, isArchived });
