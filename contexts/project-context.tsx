"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import useSWR from "swr";
import { api } from "@/client/shared/api/orpc-client";
import { PROJECTS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { ProjectDto } from "@/client/shared/api/types";
import {
  readProjectCookie,
  writeProjectCookie,
} from "@/lib/chat/composer-cookies";
import { useIsProjectsRedesign } from "./projects-redesign-context";

export type ProjectContextValue = {
  currentProjectId: string | null;
  setProjectId: (projectId: string | null) => void;
  projects: ProjectDto[];
  isLoading: boolean;
  refreshProjects: () => void;
};

const fetchProjects = async (): Promise<ProjectDto[]> =>
  (await api.projects.list()).items;

/** A chat page provides it again, with the project of that chat. */
export const ProjectContext = createContext<ProjectContextValue | undefined>(
  undefined
);

export function ProjectProvider({
  children,
  initialProjectId,
}: {
  children: ReactNode;
  initialProjectId: string | null;
}) {
  // In the redesign the project belongs to the chat (`ChatProjectProvider`):
  // there is no app-wide choice, and the cookie is neither read nor written.
  const isRedesign = useIsProjectsRedesign();
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(
    initialProjectId
  );
  const currentProjectIdRef = useRef(currentProjectId);

  useEffect(() => {
    currentProjectIdRef.current = currentProjectId;
  }, [currentProjectId]);

  const {
    data: projects,
    isLoading,
    mutate: refreshProjects,
  } = useSWR<ProjectDto[]>(PROJECTS_SWR_KEY, fetchProjects);

  // The router may restore this layout from its cache (back and forward) with
  // the value of an earlier request; the cookie is the current choice.
  useEffect(() => {
    if (!isRedesign) {
      setCurrentProjectId(readProjectCookie());
    }
  }, [isRedesign]);

  // Clear selected project if it was deleted
  useEffect(() => {
    if (projects && currentProjectId) {
      const stillExists = projects.some((p) => p.id === currentProjectId);
      if (!stillExists) {
        setCurrentProjectId(null);
        writeProjectCookie(null);
      }
    }
  }, [projects, currentProjectId]);

  const setProjectId = useCallback(
    (projectId: string | null) => {
      if (isRedesign) {
        return;
      }
      setCurrentProjectId(projectId);
      currentProjectIdRef.current = projectId;
      writeProjectCookie(projectId);
    },
    [isRedesign]
  );

  const handleRefreshProjects = useCallback(() => {
    refreshProjects();
  }, [refreshProjects]);

  const value = useMemo(
    () => ({
      currentProjectId,
      setProjectId,
      projects: projects ?? [],
      isLoading,
      refreshProjects: handleRefreshProjects,
    }),
    [currentProjectId, setProjectId, projects, isLoading, handleRefreshProjects]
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
