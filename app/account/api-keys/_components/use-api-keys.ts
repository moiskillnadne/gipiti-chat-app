"use client";

import useSWR, { type SWRResponse } from "swr";
import { api } from "@/client/shared/api/orpc-client";
import { API_KEYS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { ApiKeyListDto } from "@/client/shared/api/types";

const fetchApiKeys = (): Promise<ApiKeyListDto> => api.me.apiKeys.list();

/**
 * The caller's keys, the access state and the summary. The page reads them on
 * the server and passes them in, so the first paint has the list; with
 * `revalidateIfStale: false` SWR does not refetch it right after hydration,
 * and the browser asks again only after a change (`mutate`), on focus or on a
 * retry.
 */
export const useApiKeys = (
  initialData: ApiKeyListDto
): SWRResponse<ApiKeyListDto> =>
  useSWR<ApiKeyListDto>(API_KEYS_SWR_KEY, fetchApiKeys, {
    fallbackData: initialData,
    revalidateIfStale: false,
  });
