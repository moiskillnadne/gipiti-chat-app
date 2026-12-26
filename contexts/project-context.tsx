"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";
import useSWR from "swr";
import { api } from "@/client/shared/api/orpc-client";
import { PROJECTS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";

export type ProjectContextValue = {
  currentProjectId: string | null;
  setProjectId: (projectId: string | null) => void;
  projects: ProjectDto[];
  isLoading: boolean;
};

const fetchProjects = async (): Promise<ProjectDto[]> =>
  (await api.projects.list()).items;

/** The project belongs to a chat, so outside one there is nothing to choose. */
const ignoreProjectChoice = (): void => {
  // Chat pages and the project page provide their own `setProjectId`.
};

/** A chat page provides it again, with the project of that chat. */
export const ProjectContext = createContext<ProjectContextValue | undefined>(
  undefined
);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { data: projects, isLoading } = useSWR<ProjectDto[]>(
    PROJECTS_SWR_KEY,
    fetchProjects
  );

  const value = useMemo(
    () => ({
      currentProjectId: null,
      setProjectId: ignoreProjectChoice,
      projects: projects ?? [],
      isLoading,
    }),
    [projects, isLoading]
  );

  return (
    <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>
  );
}

export function useProject() {
  const context = useContext(ProjectContext);
  if (context === undefined) {
    throw new Error("useProject must be used within a ProjectProvider");
  }
  return context;
}

export function useProjectRef() {
  const { currentProjectId } = useProject();
  const projectIdRef = useRef(currentProjectId);

  useEffect(() => {
    projectIdRef.current = currentProjectId;
  }, [currentProjectId]);

  return { projectIdRef };
}
