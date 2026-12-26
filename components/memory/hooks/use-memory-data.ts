import { useSyncExternalStore } from "react";
import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import {
  getMemoryKey,
  MEMORIES_SWR_KEY,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type {
  MemoriesDto,
  MemoryDto,
  ProjectDto,
} from "@/client/shared/api/types";

import { forgottenFacts } from "./memory-stores";

const NOTHING_HIDDEN: ReadonlySet<string> = new Set();

const fetchMemories = (): Promise<MemoriesDto> => api.memory.list();

const fetchProjects = async (): Promise<ProjectDto[]> =>
  (await api.projects.list()).items;

type InitialData = {
  memories: MemoriesDto;
  projects: ProjectDto[];
  memory: MemoryDto;
};

/** The list and the open memory, the server's answer until a newer one. */
export const useMemoryData = (
  projectId: string | null,
  initial: InitialData
) => {
  const memories = useSWR(MEMORIES_SWR_KEY, fetchMemories, {
    fallbackData: initial.memories,
  });
  const projects = useSWR(PROJECTS_SWR_KEY, fetchProjects, {
    fallbackData: initial.projects,
  });
  const memory = useSWR(
    getMemoryKey(projectId),
    () => api.memory.get(projectId ? { projectId } : {}),
    { fallbackData: initial.memory }
  );
  const hidden = useSyncExternalStore(
    forgottenFacts.subscribe,
    forgottenFacts.getSnapshot,
    () => NOTHING_HIDDEN
  );

  return {
    memories,
    projects,
    memory,
    facts: (memory.data ?? initial.memory).items.filter(
      ({ id }) => !hidden.has(id)
    ),
  };
};
