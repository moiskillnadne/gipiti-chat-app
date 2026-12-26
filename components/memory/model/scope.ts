/** Which memory the screen shows; null is the account memory. */
export type MemoryProjectId = string | null;

export const getMemoryHref = (projectId: MemoryProjectId): string =>
  projectId ? `/memory?project=${projectId}` : "/memory?scope=account";

export type MemorySelection = {
  projectId: MemoryProjectId;
  /** False for bare `/memory`: a phone shows the list then. */
  isChosen: boolean;
};

/** Null for an address that names no one memory (`?project=` given twice). */
export const readMemorySelection = ({
  project,
  scope,
}: {
  project?: string | string[];
  scope?: string | string[];
}): MemorySelection | null => {
  if (Array.isArray(project)) {
    return null;
  }

  return {
    // Ids are compared as the API writes them.
    projectId: project?.toLowerCase() ?? null,
    isChosen: project !== undefined || scope === "account",
  };
};
