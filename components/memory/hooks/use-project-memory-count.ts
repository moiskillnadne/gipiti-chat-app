import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { getMemoryKey } from "@/client/shared/api/swr-keys";
import type { MemoryDto } from "@/client/shared/api/types";

/** How many facts the project's memory holds; null without the feature. */
export const useProjectMemoryCount = (
  projectId: string,
  initial: MemoryDto | null
): number | null => {
  const { data } = useSWR(
    initial ? getMemoryKey(projectId) : null,
    () => api.memory.get({ projectId }),
    { fallbackData: initial ?? undefined }
  );

  return initial ? (data ?? initial).items.length : null;
};
