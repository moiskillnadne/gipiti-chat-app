import type { MemoriesDto, ProjectDto } from "@/client/shared/api/types";

export type MemoryRow = {
  project: ProjectDto;
  isEnabled: boolean;
  factCount: number;
};

/** What the open memory says about itself, newer than the list. */
export type OpenMemory = {
  projectId: string | null;
  isEnabled: boolean;
  factCount: number;
};

type MemoryState = { isEnabled: boolean; factCount: number };

const overlay = (
  projectId: string | null,
  state: MemoryState,
  open: OpenMemory | null
): MemoryState =>
  open && open.projectId === projectId
    ? { isEnabled: open.isEnabled, factCount: open.factCount }
    : { isEnabled: state.isEnabled, factCount: state.factCount };

export const buildMemoryList = (
  memories: MemoriesDto,
  projects: readonly ProjectDto[],
  open: OpenMemory | null
): { account: MemoryState; rows: MemoryRow[] } => {
  const byId = new Map(projects.map((project) => [project.id, project]));

  return {
    account: overlay(null, memories.account, open),
    // A project the list of projects does not hold yet has no name to show.
    rows: memories.projects.flatMap((memory) => {
      const project = byId.get(memory.projectId);

      return project
        ? [{ project, ...overlay(memory.projectId, memory, open) }]
        : [];
    }),
  };
};
