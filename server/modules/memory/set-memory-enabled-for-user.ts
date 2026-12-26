import { isForeignKeyViolation } from "@/server/db/foreign-key-violation";
import {
  type GetMemoryResult,
  getMemory,
} from "@/server/modules/memory/get-memory";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";
import { getProjectOwnedByUser } from "@/server/modules/projects/queries/get-project-owned-by-user";

/** The switch of one memory of the user; answers with the memory after it. */
export const setMemoryEnabledForUser = async (
  scope: MemoryScope,
  isEnabled: boolean
): Promise<GetMemoryResult> => {
  const { userId, projectId } = scope;
  if (projectId && !(await getProjectOwnedByUser({ projectId, userId }))) {
    return { status: "project_not_found" };
  }
  try {
    await setMemoryEnabled(scope, isEnabled);
  } catch (error) {
    // The project was deleted meanwhile.
    if (projectId && isForeignKeyViolation(error)) {
      return { status: "project_not_found" };
    }
    throw error;
  }
  return getMemory(scope);
};
