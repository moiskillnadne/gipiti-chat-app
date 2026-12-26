"use client";

import { createContext, type ReactNode, useContext } from "react";

const ProjectsRedesignContext = createContext(false);

/** The `isProjectsRedesignEnabled` flag, read once by the `(chat)` layout. */
export function ProjectsRedesignProvider({
  children,
  isEnabled,
}: {
  children: ReactNode;
  isEnabled: boolean;
}) {
  return (
    <ProjectsRedesignContext.Provider value={isEnabled}>
      {children}
    </ProjectsRedesignContext.Provider>
  );
}

export const useIsProjectsRedesign = (): boolean =>
  useContext(ProjectsRedesignContext);
