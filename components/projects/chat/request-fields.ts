export type ProjectRequestFields = {
  projectId?: string;
};

/**
 * What a turn request says about the project: `projectId`, which binds the chat
 * it creates.
 */
export const buildProjectFields = (
  projectId: string | null
): ProjectRequestFields => (projectId ? { projectId } : {});
