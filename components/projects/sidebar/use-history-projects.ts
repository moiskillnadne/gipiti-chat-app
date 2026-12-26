import { useMemo } from "react";
import useSWR from "swr";
import { api } from "@/client/shared/api/orpc-client";
import { ARCHIVED_PROJECTS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { ChatDto, ProjectDto } from "@/client/shared/api/types";
import { useProject } from "@/contexts/project-context";

const fetchArchived = async (): Promise<ProjectDto[]> =>
  (await api.projects.list({ archived: "true" })).items;

/**
 * The projects of the history's chats by id. The archived ones are read only
 * when a chat belongs to a project the active list does not hold.
 */
export const useHistoryProjects = (
  chats: ChatDto[],
  isEnabled: boolean
): ReadonlyMap<string, ProjectDto> => {
  const { projects, isLoading } = useProject();
  const activeIds = new Set(projects.map((project) => project.id));
  const hasUnlisted =
    isEnabled &&
    !isLoading &&
    chats.some((chat) => chat.projectId && !activeIds.has(chat.projectId));
  const { data: archived } = useSWR<ProjectDto[]>(
    hasUnlisted ? ARCHIVED_PROJECTS_SWR_KEY : null,
    fetchArchived
  );

  return useMemo(
    () =>
      new Map(
        isEnabled
          ? [...projects, ...(archived ?? [])].map((project) => [
              project.id,
              project,
            ])
          : []
      ),
    [projects, archived, isEnabled]
  );
};
