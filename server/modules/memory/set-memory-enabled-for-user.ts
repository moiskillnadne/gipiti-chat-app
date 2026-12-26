import {
  type GetMemoryResult,
  getMemory,
} from "@/server/modules/memory/get-memory";
import type { MemoryScope } from "@/server/modules/memory/memory-of-chat";
import { setMemoryEnabled } from "@/server/modules/memory/set-memory-enabled";

/** The switch of one memory of the user; answers with the memory after it. */
export const setMemoryEnabledForUser = async (
  scope: MemoryScope,
  isEnabled: boolean
): Promise<GetMemoryResult> =>
  (await setMemoryEnabled(scope, isEnabled))
    ? getMemory(scope)
    : { status: "project_not_found" };
