import { useEffect, useState } from "react";
import useSWR from "swr";

import { api } from "@/client/shared/api/orpc-client";
import { getAddableChatsKey } from "@/client/shared/api/swr-keys";
import type { ChatDto } from "@/client/shared/api/types";
import { useChatMoves } from "@/contexts/chat-moves-context";

import { filterAddableChats, getChatProjectId } from "../model/chat-list";

const SEARCH_DELAY_MS = 300;
const PAGE_LIMIT = 100;

export type AddResult = { total: number; failed: number };

export type AddChats = {
  query: string;
  setQuery: (query: string) => void;
  /** `undefined` while the list is read. */
  chats: ChatDto[] | undefined;
  hasError: boolean;
  /** There are more chats than the list shows. */
  isCut: boolean;
  selected: ReadonlyMap<string, ChatDto>;
  toggle: (chat: ChatDto) => void;
  isAdding: boolean;
  /** Moves the checked chats one after another; the failed ones stay checked. */
  add: () => Promise<AddResult>;
};

/** Picking chats of the history to add to a project. */
export const useAddChats = (projectId: string): AddChats => {
  const { movedProjects, moveChat, revalidateMoved } = useChatMoves();
  const [query, setQuery] = useState("");
  const [sentQuery, setSentQuery] = useState("");
  const [selected, setSelected] = useState<ReadonlyMap<string, ChatDto>>(
    new Map()
  );
  const [isAdding, setIsAdding] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSentQuery(query.trim()), SEARCH_DELAY_MS);

    return () => clearTimeout(timer);
  }, [query]);

  const { data, error } = useSWR(
    getAddableChatsKey(sentQuery),
    () =>
      api.chats.list({
        limit: PAGE_LIMIT,
        query: sentQuery || undefined,
      }),
    { dedupingInterval: 0, keepPreviousData: true }
  );

  const add = async (): Promise<AddResult> => {
    const chats = [...selected.values()];
    const failed = new Map<string, ChatDto>();
    setIsAdding(true);
    for (const chat of chats) {
      await moveChat({
        chatId: chat.id,
        fromProjectId: getChatProjectId(chat, movedProjects),
        toProjectId: projectId,
        onFailed: () => failed.set(chat.id, chat),
        onSettled: () => {
          // Once for the whole batch, below.
        },
      });
    }
    revalidateMoved();
    setSelected(failed);
    setIsAdding(false);

    return { total: chats.length, failed: failed.size };
  };

  return {
    query,
    setQuery,
    chats: data && filterAddableChats(data.items, projectId, movedProjects),
    hasError: Boolean(error) && !data,
    isCut: Boolean(data?.nextCursor),
    selected,
    toggle: (chat) =>
      setSelected((current) => {
        const next = new Map(current);
        if (!next.delete(chat.id)) {
          next.set(chat.id, chat);
        }

        return next;
      }),
    isAdding,
    add,
  };
};
