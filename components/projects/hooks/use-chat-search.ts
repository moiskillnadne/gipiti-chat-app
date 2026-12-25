import { useEffect, useState } from "react";
import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { getProjectChatSearchKey } from "@/client/shared/api/swr-keys";
import type { ChatDto } from "@/client/shared/api/types";

const DEBOUNCE_MS = 300;
const RESULT_LIMIT = 50;

type ChatSearch = {
  chats: ChatDto[];
  /** The server has more matches than it sent. */
  hasMore: boolean;
  isLoading: boolean;
  hasError: boolean;
  retry: () => void;
};

/**
 * The chats of projects whose title has the query. The answer is kept per query,
 * so a late answer to an earlier query is never shown.
 */
export const useChatSearch = (query: string): ChatSearch => {
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState(trimmed);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [trimmed]);

  const { data, error, isLoading, mutate } = useSWR(
    debounced ? getProjectChatSearchKey(debounced) : null,
    ([, , , searched]) =>
      api.chats.list({
        query: searched,
        inProject: "true",
        limit: RESULT_LIMIT,
      })
  );

  const isWaiting = trimmed !== debounced;

  return {
    chats: isWaiting || !trimmed ? [] : (data?.items ?? []),
    hasMore: !isWaiting && Boolean(data?.nextCursor),
    isLoading: Boolean(trimmed) && (isWaiting || isLoading),
    hasError: !isWaiting && Boolean(error) && !data,
    retry: () => mutate(),
  };
};
