import { useEffect, useMemo, useRef } from "react";
import { useSWRConfig } from "swr";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  ARCHIVED_PROJECTS_SWR_KEY,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { useProject } from "@/contexts/project-context";
import { useTranslations } from "@/lib/i18n/translate";

import {
  createProjectMutations,
  type MutationResult,
  type ProjectDetails,
  type ProjectMutations,
} from "../model/project-mutations";
import { useDescribeError } from "./use-describe-error";

export type { ProjectDetails } from "../model/project-mutations";

/** `null` when it was saved, else the text of the refusal. */
export type SaveOutcome = string | null;

export type ProjectActions = {
  togglePin: (project: ProjectDto) => Promise<boolean>;
  saveDetails: (
    project: ProjectDto,
    details: ProjectDetails
  ) => Promise<SaveOutcome>;
  archive: (project: ProjectDto) => Promise<void>;
  restore: (project: ProjectDto) => Promise<void>;
  remove: (project: ProjectDto) => Promise<boolean>;
};

const removeOnServer = async (projectId: string): Promise<void> => {
  try {
    await api.projects.remove({ projectId });
  } catch (error) {
    // Already gone (another tab, a retry) counts as done.
    if (getApiErrorCode(error) !== "NOT_FOUND") {
      throw error;
    }
  }
};

/** What can be done with a project of the list, with the toasts of the outcome. */
export const useProjectActions = (): ProjectActions => {
  const t = useTranslations("projects.redesign");
  const { mutate } = useSWRConfig();
  const describeError = useDescribeError();
  const { currentProjectId, setProjectId } = useProject();
  const selection = useRef({ currentProjectId, setProjectId });

  useEffect(() => {
    selection.current = { currentProjectId, setProjectId };
  }, [currentProjectId, setProjectId]);

  // One per screen: it holds the queue of the requests under way.
  const mutations: ProjectMutations = useMemo(
    () =>
      createProjectMutations({
        change: (list, update) =>
          mutate<ProjectDto[]>(
            list === "active" ? PROJECTS_SWR_KEY : ARCHIVED_PROJECTS_SWR_KEY,
            update,
            { revalidate: false }
          ),
        revalidate: () => {
          mutate(PROJECTS_SWR_KEY);
          mutate(ARCHIVED_PROJECTS_SWR_KEY);
        },
        update: (projectId, patch) =>
          api.projects.update({ projectId, ...patch }),
        remove: removeOnServer,
        getSelectedId: () => selection.current.currentProjectId,
        select: (projectId) => selection.current.setProjectId(projectId),
      }),
    [mutate]
  );

  return useMemo(() => {
    /** True when done; a refusal is shown as a toast. */
    const report = async (
      pending: Promise<MutationResult>,
      fallbackKey: "api.projectSaveFailed" | "api.projectDeleteFailed",
      successText?: string
    ): Promise<boolean> => {
      const result = await pending;
      if (!result.isDone) {
        toast({
          type: "error",
          description: describeError(result.error, fallbackKey),
        });
      } else if (successText) {
        toast({ type: "success", description: successText });
      }

      return result.isDone;
    };

    return {
      togglePin: (project) =>
        report(
          mutations.setPinned(project, !project.pinned),
          "api.projectSaveFailed"
        ),
      saveDetails: async (project, details) => {
        const result = await mutations.saveDetails(project, details);

        return result.isDone
          ? null
          : describeError(result.error, "api.projectSaveFailed");
      },
      archive: async (project) => {
        await report(
          mutations.setArchived(project, true),
          "api.projectSaveFailed",
          t("archived")
        );
      },
      restore: async (project) => {
        await report(
          mutations.setArchived(project, false),
          "api.projectSaveFailed",
          t("restored")
        );
      },
      remove: (project) =>
        report(
          mutations.remove(project),
          "api.projectDeleteFailed",
          t("deleted")
        ),
    };
  }, [describeError, mutations, t]);
};
