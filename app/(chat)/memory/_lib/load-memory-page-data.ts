import { ORPCError } from "@orpc/server";
import { notFound } from "next/navigation";

import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import type {
  MemoriesDto,
  MemoryDto,
  ProjectDto,
} from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";

export type MemoryPageData = {
  memories: MemoriesDto;
  projects: ProjectDto[];
  memory: MemoryDto;
  /** The open project, which may be archived and so not in `projects`. */
  project: ProjectDto | null;
};

/** What the memory page reads from `/api/v1`, in parallel. */
export const loadMemoryPageData = (
  projectId: string | null
): Promise<MemoryPageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    try {
      const [memories, projects, memory, project] = await Promise.all([
        api.memory.list(),
        api.projects.list(),
        api.memory.get(projectId ? { projectId } : {}),
        projectId ? api.projects.get({ projectId }) : null,
      ]);

      return { memories, projects: projects.items, memory, project };
    } catch (error) {
      // No such project of this account, or the feature went off meanwhile.
      if (
        error instanceof ORPCError &&
        ["NOT_FOUND", "BAD_REQUEST", "FORBIDDEN"].includes(error.code)
      ) {
        notFound();
      }

      throw error;
    }
  });
};
