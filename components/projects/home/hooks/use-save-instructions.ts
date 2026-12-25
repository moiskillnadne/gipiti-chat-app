import { useCallback } from "react";
import { useSWRConfig } from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { getProjectKey, PROJECTS_SWR_KEY } from "@/client/shared/api/swr-keys";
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
        await mutate<ProjectDto[]>(
          PROJECTS_SWR_KEY,
          (projects) =>
            projects?.map((project) =>
              project.id === projectId ? saved : project
            ),
          { revalidate: true }
        );

        return null;
      } catch (error) {
        return describeError(error, "api.projectSaveFailed");
      }
    },
    [projectId, mutate, describeError]
  );
};
