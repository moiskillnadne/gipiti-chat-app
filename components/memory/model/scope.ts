/** Which memory the screen shows; null is the account memory. */
export type MemoryProjectId = string | null;

const MEMORY_PATH = "/account/memory";

/** The list of the projects that have a memory. */
export const MEMORY_PROJECTS_HREF = `${MEMORY_PATH}?view=projects`;

export const getMemoryHref = (projectId: MemoryProjectId): string =>
  projectId ? `${MEMORY_PATH}?project=${projectId}` : MEMORY_PATH;

export type MemorySelection =
  | { view: "account"; projectId: null }
  | { view: "projects"; projectId: null }
  | { view: "project"; projectId: string };

/** Null for an address that names no one memory (`?project=` given twice). */
export const readMemorySelection = ({
  project,
  view,
}: {
  project?: string | string[];
  view?: string | string[];
}): MemorySelection | null => {
  if (Array.isArray(project)) {
    return null;
  }
  if (project !== undefined) {
    // Ids are compared as the API writes them.
    return { view: "project", projectId: project.toLowerCase() };
  }

  return {
    view: view === "projects" ? "projects" : "account",
    projectId: null,
  };
};
