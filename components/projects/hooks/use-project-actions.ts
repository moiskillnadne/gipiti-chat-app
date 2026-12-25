import { useCallback, useMemo, useRef } from "react";
import { useSWRConfig } from "swr";
import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  ARCHIVED_PROJECTS_SWR_KEY,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";

import {
  addProject,
  type ProjectPatch,
  patchProject,
  removeProject,
} from "../model/list";
import { useDescribeError } from "./use-describe-error";

export type ProjectDetails = {
  name: string;
  description: string | null;
  swatch: "sw1" | "sw2" | "sw3" | "sw4" | "sw5" | "sw6";
};

export type ProjectActions = {
  togglePin: (project: ProjectDto) => Promise<void>;
  saveDetails: (project: ProjectDto, details: ProjectDetails) => Promise<void>;
  archive: (project: ProjectDto) => Promise<void>;
  restore: (project: ProjectDto) => Promise<void>;
  remove: (project: ProjectDto) => Promise<void>;
};

type ListKey = typeof PROJECTS_SWR_KEY | typeof ARCHIVED_PROJECTS_SWR_KEY;

type Change = {
  apply: () => void;
  revert: () => void;
  request: () => Promise<unknown>;
  successText?: string;
};

/**
 * What can be done with a project of the list. Pin, rename, archive and restore
 * show at once and are taken back when the server refuses; one project takes one
 * action at a time, so a double click sends one request.
 */
export const useProjectActions = (): ProjectActions => {
  const t = useTranslations("projects.redesign");
  const { mutate } = useSWRConfig();
  const describeError = useDescribeError();
  const busyIds = useRef(new Set<string>());

  const change = useCallback(
    (key: ListKey, update: (list?: ProjectDto[]) => ProjectDto[] | undefined) =>
      mutate<ProjectDto[]>(key, update, { revalidate: false }),
    [mutate]
  );

  const revalidate = useCallback((): void => {
    // A later reload would undo what another action shows and has not saved yet.
    if (busyIds.current.size === 0) {
      mutate(PROJECTS_SWR_KEY);
      mutate(ARCHIVED_PROJECTS_SWR_KEY);
    }
  }, [mutate]);

  const runOptimistic = useCallback(
    async (projectId: string, changes: Change): Promise<void> => {
      if (busyIds.current.has(projectId)) {
        return;
      }
      busyIds.current.add(projectId);
      changes.apply();
      try {
        await changes.request();
        if (changes.successText) {
          toast({ type: "success", description: changes.successText });
        }
      } catch (error) {
        changes.revert();
        toast({
          type: "error",
          description: describeError(error, "api.projectSaveFailed"),
        });
      } finally {
        busyIds.current.delete(projectId);
        revalidate();
      }
    },
    [describeError, revalidate]
  );

  return useMemo(() => {
    const patchActive = (id: string, patch: ProjectPatch): void => {
      change(PROJECTS_SWR_KEY, (list) => patchProject(list, id, patch));
    };

    const move = (project: ProjectDto, isArchived: boolean): Change => {
      const from = isArchived ? PROJECTS_SWR_KEY : ARCHIVED_PROJECTS_SWR_KEY;
      const to = isArchived ? ARCHIVED_PROJECTS_SWR_KEY : PROJECTS_SWR_KEY;
      const transfer = (source: ListKey, target: ListKey, next: ProjectDto) => {
        change(source, (list) => removeProject(list, next.id));
        change(target, (list) => addProject(list, next));
      };

      return {
        apply: () => transfer(from, to, { ...project, isArchived }),
        revert: () => transfer(to, from, project),
        request: () =>
          api.projects.update({ projectId: project.id, isArchived }),
        successText: t(isArchived ? "archived" : "restored"),
      };
    };

    return {
      togglePin: (project) =>
        runOptimistic(project.id, {
          apply: () => patchActive(project.id, { pinned: !project.pinned }),
          revert: () => patchActive(project.id, { pinned: project.pinned }),
          request: () =>
            api.projects.update({
              projectId: project.id,
              pinned: !project.pinned,
            }),
        }),
      saveDetails: (project, details) =>
        runOptimistic(project.id, {
          apply: () => patchActive(project.id, details),
          revert: () =>
            patchActive(project.id, {
              name: project.name,
              description: project.description,
              swatch: project.swatch,
            }),
          request: () =>
            api.projects.update({ projectId: project.id, ...details }),
        }),
      archive: (project) => runOptimistic(project.id, move(project, true)),
      restore: (project) => runOptimistic(project.id, move(project, false)),
      remove: async (project) => {
        if (busyIds.current.has(project.id)) {
          return;
        }
        busyIds.current.add(project.id);
        try {
          await api.projects.remove({ projectId: project.id });
        } catch (error) {
          // Already gone (another tab, a retry) counts as done.
          if (getApiErrorCode(error) !== "NOT_FOUND") {
            busyIds.current.delete(project.id);
            toast({
              type: "error",
              description: describeError(error, "api.projectDeleteFailed"),
            });
            return;
          }
        }
        change(PROJECTS_SWR_KEY, (list) => removeProject(list, project.id));
        change(ARCHIVED_PROJECTS_SWR_KEY, (list) =>
          removeProject(list, project.id)
        );
        busyIds.current.delete(project.id);
        toast({ type: "success", description: t("deleted") });
        revalidate();
      },
    };
  }, [change, describeError, revalidate, runOptimistic, t]);
};
