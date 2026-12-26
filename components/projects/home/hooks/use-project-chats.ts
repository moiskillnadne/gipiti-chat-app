import { useEffect, useState } from "react";
import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { getProjectChatsKey } from "@/client/shared/api/swr-keys";
import type { ChatDto } from "@/client/shared/api/types";
import { useChatMoves } from "@/contexts/chat-moves-context";

import {
  appendPage,
  filterProjectChats,
  mergeFirstPage,
} from "../model/chat-list";

const PAGE_SIZE = 20;

export type ProjectChats = {
  /** `undefined` until the first page is read. */
  chats: ChatDto[] | undefined;
  hasError: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  hasMoreFailed: boolean;
  loadMore: () => Promise<void>;
  reload: () => void;
  /** Forgets the later pages: a chat added now may belong on one of them. */
  reset: () => void;
  /** Takes a chat off the list at once, or puts it back. */
  setHidden: (chatId: string, isHidden: boolean) => void;
};

/** The chats of a project, page by page, the first read again on every visit. */
export const useProjectChats = (projectId: string): ProjectChats => {
  const { movedProjects } = useChatMoves();
  const { data, error, mutate } = useSWR(
    getProjectChatsKey(projectId),
    () => api.projects.chats.list({ projectId, limit: PAGE_SIZE }),
    // Coming back right after a send must not be answered from the last read.
    { dedupingInterval: 0 }
  );
  const [known, setKnown] = useState<ChatDto[]>([]);
  // `undefined`: no later page was read, the first page's cursor counts.
  const [laterCursor, setLaterCursor] = useState<string | null>();
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreFailed, setHasMoreFailed] = useState(false);
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (data) {
      setKnown((current) => mergeFirstPage(data, current));
    }
  }, [data]);

  const cursor =
    laterCursor === undefined ? (data?.nextCursor ?? null) : laterCursor;
  const chats = data
    ? filterProjectChats(
        mergeFirstPage(data, known),
        projectId,
        movedProjects,
        hiddenIds
      )
    : undefined;

  const loadMore = async (): Promise<void> => {
    if (!cursor || isLoadingMore) {
      return;
    }
    setIsLoadingMore(true);
    setHasMoreFailed(false);
    try {
      const page = await api.projects.chats.list({
        projectId,
        limit: PAGE_SIZE,
        cursor,
      });
      // The first page may not be among the known chats after a `reset`.
      setKnown((current) =>
        appendPage(data ? mergeFirstPage(data, current) : current, page.items)
      );
      setLaterCursor(page.nextCursor);
    } catch {
      setHasMoreFailed(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  return {
    chats,
    hasError: Boolean(error) && !data,
    hasMore: Boolean(data?.nextCursor) && cursor !== null,
    isLoadingMore,
    hasMoreFailed,
    loadMore,
    reload: () => {
      mutate();
    },
    reset: () => {
      setKnown([]);
      setLaterCursor(undefined);
      mutate();
    },
    setHidden: (chatId, isHidden) =>
      setHiddenIds((current) => {
        const next = new Set(current);
        if (isHidden) {
          next.add(chatId);
        } else {
          next.delete(chatId);
        }

        return next;
      }),
  };
};
