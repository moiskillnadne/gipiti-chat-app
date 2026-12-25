import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { getProjectKey } from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";

import {
  useActiveProjects,
  useArchivedProjects,
} from "../../hooks/use-projects-data";

/**
 * The page's project as the caches have it now: the lists show a change at
 * once, and the server-rendered copy stands in until they are read.
 */
export const useLiveProject = (initialProject: ProjectDto): ProjectDto => {
  const projectId = initialProject.id;
  const { data: active } = useActiveProjects();
  const { data: archived } = useArchivedProjects();
  const { data: single } = useSWR(
    getProjectKey(projectId),
    () => api.projects.get({ projectId }),
    { fallbackData: initialProject, shouldRetryOnError: false }
  );
  const isThis = (project: ProjectDto): boolean => project.id === projectId;

  return (
    active?.find(isThis) ?? archived?.find(isThis) ?? single ?? initialProject
  );
};
