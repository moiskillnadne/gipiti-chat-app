import { unstable_rethrow } from "next/navigation";

import { checkMemoryFlag } from "@/app/account/memory/_lib/check-memory-flag";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import type { MemoryRowData } from "./account-sections";

/**
 * What the «Память» row reads; null when memory is off for the user. It never
 * throws: a list that cannot be read leaves the row without a value.
 */
export const loadMemoryRow = async (): Promise<MemoryRowData | null> => {
  if (!(await checkMemoryFlag())) {
    return null;
  }

  try {
    return { memories: await createServerCaller().memory.list() };
  } catch (error) {
    // Next's own control flow is not a failure of the row.
    unstable_rethrow(error);
    console.error("[account] Could not read the memories", error);

    return { memories: null };
  }
};
