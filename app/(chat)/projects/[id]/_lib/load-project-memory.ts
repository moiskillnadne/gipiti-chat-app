import { ORPCError } from "@orpc/server";
import { unstable_rethrow } from "next/navigation";

import type { MemoryDto } from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";

/**
 * The project's memory for its tile. The API answers for the flag itself, so
 * this runs beside the other reads. Null without the feature, for a project
 * that is not the caller's and when it cannot be read: the page is not about
 * memory and renders without the tile.
 */
export const loadProjectMemory = async (
  projectId: string
): Promise<MemoryDto | null> => {
  try {
    return await createServerCaller().memory.get({ projectId });
  } catch (error) {
    unstable_rethrow(error);
    const isExpected =
      error instanceof ORPCError &&
      ["FORBIDDEN", "NOT_FOUND", "BAD_REQUEST"].includes(error.code);
    if (!isExpected) {
      console.error("[memory] Could not read the project's memory", error);
    }

    return null;
  }
};
