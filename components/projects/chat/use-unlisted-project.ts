import useSWR from "swr";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { getProjectKey } from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";

type UnlistedProject = {
  project: ProjectDto | undefined;
  /** There is no such project of this account. */
  isMissing: boolean;
};

/** Reads a project the active list does not hold: it may be archived. */
export const useUnlistedProject = (
  projectId: string | null,
  projects: ProjectDto[],
  isLoading: boolean
): UnlistedProject => {
  const isUnlisted =
    projectId !== null &&
    !isLoading &&
    !projects.some((project) => project.id === projectId);
  const { data, error } = useSWR(
    isUnlisted && projectId ? getProjectKey(projectId) : null,
    () => api.projects.get({ projectId: projectId ?? "" }),
    { shouldRetryOnError: false }
  );

  return {
    project: isUnlisted ? data : undefined,
    isMissing: isUnlisted && getApiErrorCode(error) === "NOT_FOUND",
  };
};
