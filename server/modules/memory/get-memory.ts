import { MAX_FACTS_PER_PROJECT } from "@/server/modules/memory/memory-config";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { findMemory } from "@/server/modules/memory/queries/memories";
import {
  listUserFacts,
  type UserFact,
} from "@/server/modules/memory/queries/user-facts";
import { getProjectOwnedByUser } from "@/server/modules/projects/queries/get-project-owned-by-user";

export type MemoryContent = {
  isEnabled: boolean;
  items: UserFact[];
  limit: number;
};

export type GetMemoryResult =
  | { status: "ok"; memory: MemoryContent }
  /** No such project, or it is another user's. */
  | { status: "project_not_found" };

/** One memory of the user. Writes nothing: no row means enabled and empty. */
export const getMemory = async (
  scope: MemoryScope
): Promise<GetMemoryResult> => {
  const { userId, projectId } = scope;
  if (projectId && !(await getProjectOwnedByUser({ projectId, userId }))) {
    return { status: "project_not_found" };
  }
  const [row, items] = await Promise.all([
    findMemory(scope),
    listUserFacts(scope),
  ]);

  return {
    status: "ok",
    memory: {
      isEnabled: row?.isEnabled ?? true,
      items,
      limit: MAX_FACTS_PER_PROJECT,
    },
  };
};
