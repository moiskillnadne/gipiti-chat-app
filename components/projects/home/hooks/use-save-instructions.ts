import { useCallback } from "react";
import { useSWRConfig } from "swr";

import { api } from "@/client/shared/api/orpc-client";
import {
  ARCHIVED_PROJECTS_SWR_KEY,
  getProjectKey,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";

import { useDescribeError } from "../../hooks/use-describe-error";

/** Saves the instructions; answers the text of a refusal, else `null`. */
export const useSaveInstructions = (
  projectId: string
): ((instructions: string) => Promise<string | null>) => {
  const { mutate } = useSWRConfig();
  const describeError = useDescribeError();

  return useCallback(
    async (instructions) => {
      try {
        const saved = await api.projects.update({ projectId, instructions });
        mutate(getProjectKey(projectId), saved, { revalidate: false });
        // The page reads the list that holds the project, archived or not.
        const replace = (projects?: ProjectDto[]): ProjectDto[] | undefined =>
          projects?.map((project) =>
            project.id === projectId ? saved : project
          );
        await Promise.all(
          [PROJECTS_SWR_KEY, ARCHIVED_PROJECTS_SWR_KEY].map((key) =>
            mutate<ProjectDto[]>(key, replace, { revalidate: true })
          )
        );

        return null;
      } catch (error) {
        return describeError(error, "api.projectSaveFailed");
      }
    },
    [projectId, mutate, describeError]
  );
};
