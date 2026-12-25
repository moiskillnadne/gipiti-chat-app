import type { ProjectDto } from "@/client/shared/api/types";

export type SortOrder = "activity" | "name";

export type ProjectSections = {
  pinned: ProjectDto[];
  recent: ProjectDto[];
};

export const DEFAULT_SORT_ORDER: SortOrder = "activity";

export const parseSortOrder = (stored: string | null): SortOrder =>
  stored === "name" ? "name" : DEFAULT_SORT_ORDER;

const compareByActivity = (first: ProjectDto, second: ProjectDto): number =>
  Date.parse(second.lastActivityAt) - Date.parse(first.lastActivityAt);

const compareByName = (first: ProjectDto, second: ProjectDto): number =>
  first.name.localeCompare(second.name, "ru");

export const sortProjects = (
  projects: readonly ProjectDto[],
  order: SortOrder
): ProjectDto[] =>
  [...projects].sort(order === "name" ? compareByName : compareByActivity);

/** The pinned ones and the rest, each in the chosen order. */
export const splitIntoSections = (
  projects: readonly ProjectDto[],
  order: SortOrder
): ProjectSections => {
  const sorted = sortProjects(projects, order);

  return {
    pinned: sorted.filter((project) => project.pinned),
    recent: sorted.filter((project) => !project.pinned),
  };
};

export type ProjectPatch = Partial<
  Pick<ProjectDto, "pinned" | "name" | "description" | "swatch" | "isArchived">
>;

/** The list with one project changed; a list that is not loaded stays so. */
export const patchProject = (
  projects: ProjectDto[] | undefined,
  projectId: string,
  patch: ProjectPatch
): ProjectDto[] | undefined =>
  projects?.map((project) =>
    project.id === projectId ? { ...project, ...patch } : project
  );

export const removeProject = (
  projects: ProjectDto[] | undefined,
  projectId: string
): ProjectDto[] | undefined =>
  projects?.filter((project) => project.id !== projectId);

export const addProject = (
  projects: ProjectDto[] | undefined,
  added: ProjectDto
): ProjectDto[] | undefined =>
  projects && [added, ...projects.filter((project) => project.id !== added.id)];
