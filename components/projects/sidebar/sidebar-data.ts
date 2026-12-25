import type { ProjectDto } from "@/client/shared/api/types";

export const SIDEBAR_PINNED_LIMIT = 5;

export type SidebarProjects = {
  rows: ProjectDto[];
  /** There are pinned projects the rows leave out. */
  hasMore: boolean;
  /** False when the only row is the open chat's unpinned project. */
  hasPinned: boolean;
};

/**
 * The projects the sidebar lists: the pinned ones, at most five, and the
 * project of the open chat whether or not it is among them. `projects` holds
 * no archived project.
 */
export const buildSidebarProjects = (
  projects: readonly ProjectDto[],
  openProjectId: string | null
): SidebarProjects => {
  const pinned = projects.filter((project) => project.pinned);
  const shown = pinned.slice(0, SIDEBAR_PINNED_LIMIT);
  const open = projects.find((project) => project.id === openProjectId);
  const isOpenShown = shown.some((project) => project.id === openProjectId);

  return {
    rows: open && !isOpenShown ? [...shown, open] : shown,
    hasMore: pinned.length > SIDEBAR_PINNED_LIMIT,
    hasPinned: pinned.length > 0,
  };
};
