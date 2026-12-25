import useSWR, { type SWRResponse } from "swr";

import { api } from "@/client/shared/api/orpc-client";
import {
  ARCHIVED_PROJECTS_SWR_KEY,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";

const fetchActive = async (): Promise<ProjectDto[]> =>
  (await api.projects.list()).items;

const fetchArchived = async (): Promise<ProjectDto[]> =>
  (await api.projects.list({ archived: "true" })).items;

/** The active projects, under the key the rest of the app reads too. */
export const useActiveProjects = (): SWRResponse<ProjectDto[]> =>
  useSWR<ProjectDto[]>(PROJECTS_SWR_KEY, fetchActive);

export const useArchivedProjects = (): SWRResponse<ProjectDto[]> =>
  useSWR<ProjectDto[]>(ARCHIVED_PROJECTS_SWR_KEY, fetchArchived);
