import type { ProjectDto } from "@/client/shared/api/types";

import { createKeyedQueue } from "./keyed-queue";
import {
  addProject,
  type ProjectPatch,
  patchProject,
  removeProject,
} from "./list";

export type ProjectDetails = {
  name: string;
  description: string | null;
  swatch: "sw1" | "sw2" | "sw3" | "sw4" | "sw5" | "sw6";
};

export type ListName = "active" | "archived";

export type MutationResult =
  | { isDone: true }
  | { isDone: false; error: unknown };

export type ProjectMutationPorts = {
  /** Changes a cached list; a list that is not loaded stays so. */
  change: (
    list: ListName,
    update: (projects?: ProjectDto[]) => ProjectDto[] | undefined
  ) => Promise<unknown>;
  /** Reads both lists again from the server. */
  revalidate: () => void;
  update: (
    projectId: string,
    patch: ProjectPatch & Partial<ProjectDetails>
  ) => Promise<unknown>;
  /** Resolves also for a project that is already gone. */
  remove: (projectId: string) => Promise<unknown>;
  /** The project the composer has selected. */
  getSelectedId: () => string | null;
  select: (projectId: string) => void;
};

export type ProjectMutations = {
  setPinned: (
    project: ProjectDto,
    isPinned: boolean
  ) => Promise<MutationResult>;
  saveDetails: (
    project: ProjectDto,
    details: ProjectDetails
  ) => Promise<MutationResult>;
  setArchived: (
    project: ProjectDto,
    isArchived: boolean
  ) => Promise<MutationResult>;
  remove: (project: ProjectDto) => Promise<MutationResult>;
};

type Change = {
  apply: () => Promise<unknown>;
  revert: () => Promise<unknown>;
  request: () => Promise<unknown>;
};

/**
 * The changes of projects. Each shows at once and is taken back when the server
 * refuses; a delete shows only once it happened. The requests of one project go
 * one after another, and the lists are read again when nothing is left waiting.
 */
export const createProjectMutations = (
  ports: ProjectMutationPorts
): ProjectMutations => {
  const queue = createKeyedQueue();

  const run = async (
    projectId: string,
    intent: string,
    changes: Change
  ): Promise<MutationResult> => {
    let applied: Promise<unknown> = Promise.resolve();
    const result = queue.run(
      projectId,
      intent,
      async () => {
        try {
          await applied;
          await changes.request();

          return { isDone: true } as const;
        } catch (error) {
          await changes.revert();

          return { isDone: false, error } as const;
        }
      },
      // Shows at once, not when the queue gets to it.
      () => {
        applied = changes.apply();
      }
    );
    const settled = await result;
    if (queue.isIdle()) {
      ports.revalidate();
    }

    return settled;
  };

  const patchActive = (id: string, patch: ProjectPatch): Promise<unknown> =>
    ports.change("active", (list) => patchProject(list, id, patch));

  const transfer = (
    from: ListName,
    to: ListName,
    project: ProjectDto
  ): Promise<unknown> =>
    Promise.all([
      ports.change(from, (list) => removeProject(list, project.id)),
      ports.change(to, (list) => addProject(list, project)),
    ]);

  return {
    setPinned: (project, isPinned) =>
      run(project.id, `pinned:${isPinned}`, {
        apply: () => patchActive(project.id, { pinned: isPinned }),
        revert: () => patchActive(project.id, { pinned: project.pinned }),
        request: () => ports.update(project.id, { pinned: isPinned }),
      }),
    saveDetails: (project, details) =>
      run(project.id, `details:${JSON.stringify(details)}`, {
        apply: () => patchActive(project.id, details),
        revert: () =>
          patchActive(project.id, {
            name: project.name,
            description: project.description,
            swatch: project.swatch,
          }),
        request: () => ports.update(project.id, details),
      }),
    setArchived: (project, isArchived) => {
      const from = isArchived ? "active" : "archived";
      const to = isArchived ? "archived" : "active";
      // Leaving the active list unselects the project in the composer.
      const wasSelected = ports.getSelectedId() === project.id;

      return run(project.id, `archived:${isArchived}`, {
        apply: () => transfer(from, to, { ...project, isArchived }),
        revert: async () => {
          await transfer(to, from, project);
          if (wasSelected && ports.getSelectedId() === null) {
            ports.select(project.id);
          }
        },
        request: () => ports.update(project.id, { isArchived }),
      });
    },
    remove: (project) =>
      run(project.id, "remove", {
        apply: () => Promise.resolve(),
        revert: () => Promise.resolve(),
        request: async () => {
          await ports.remove(project.id);
          await Promise.all([
            ports.change("active", (list) => removeProject(list, project.id)),
            ports.change("archived", (list) => removeProject(list, project.id)),
          ]);
        },
      }),
  };
};
