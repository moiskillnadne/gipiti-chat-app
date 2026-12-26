import {
  useActiveProjects,
  useArchivedProjects,
} from "../../hooks/use-projects-data";

/** The names of the user's projects, the archived ones included, by id. */
export const useProjectNames = (): ReadonlyMap<string, string> => {
  const { data: active = [] } = useActiveProjects();
  const { data: archived = [] } = useArchivedProjects();

  return new Map(
    [...active, ...archived].map((project) => [project.id, project.name])
  );
};
