export type ProjectRequestFields = {
  projectId?: string;
  selectedProjectId?: string;
};

/**
 * What a turn request says about the project. The redesign sends `projectId`,
 * which binds the chat it creates; without it the request carries
 * `selectedProjectId`, which counts for one turn only.
 */
export const buildProjectFields = (
  isRedesignEnabled: boolean,
  projectId: string | null
): ProjectRequestFields => {
  if (!projectId) {
    return {};
  }

  return isRedesignEnabled ? { projectId } : { selectedProjectId: projectId };
};
