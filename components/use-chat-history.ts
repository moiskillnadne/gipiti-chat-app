"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import useSWRInfinite from "swr/infinite";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  type ChatHistoryKey,
  getChatHistoryKey,
  isProjectChatsKey,
} from "@/client/shared/api/swr-keys";
import type { ChatListDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { findChat, withChatRestored, withoutChat } from "./chat-history-cache";
import { shouldLoadNextPage } from "./chat-history-paging";

type ChatHistory = {
  pages: ChatListDto[];
  /** Set only when a read failed and there is no chat to show instead. */
  loadError: unknown;
  isLoading: boolean;
  isValidating: boolean;
  hasReachedEnd: boolean;
  setSentinelInView: (isInView: boolean) => void;
  /** False when the chat is still there. */
  deleteChat: (chatId: string) => Promise<boolean>;
};

const NOT_FOUND_CODE = "NOT_FOUND";

const fetchChatPage = ([
  ,
  ,
  limit,
  cursor,
]: ChatHistoryKey): Promise<ChatListDto> =>
  api.chats.list({ limit, cursor: cursor ?? undefined });

/**
 * Reads the sidebar history from v1, page by page, and owns deleting one chat.
 * The cached pages are the one source of truth: a deleted chat leaves them at
 * once and comes back, with a toast, when the server refuses.
 */
export const useChatHistory = (): ChatHistory => {
  const t = useTranslations("chat.sidebar");
  const tErrors = useTranslations("errors");
  const {
    data,
    error: readError,
    setSize,
    isValidating,
    isLoading,
    mutate,
  } = useSWRInfinite(getChatHistoryKey, fetchChatPage, { fallbackData: [] });
  const { mutate: mutateAll } = useSWRConfig();
  // A second delete of a chat whose request is in flight is ignored.
  const inFlightIds = useRef<Set<string>>(new Set());
  const [isSentinelInView, setSentinelInView] = useState(false);
  const pages = data ?? [];

  const hasReachedEnd = pages.some((page) => page.nextCursor === null);

  const hasNoChats = pages.every((page) => page.items.length === 0);

  // One place decides when to ask for the next page (see the predicate). Known,
  // bounded: when a page arrives this can run before the observer reports the
  // sentinel gone, so one arrival may request one extra page; it stops there.
  useEffect(() => {
    const isNextPageNeeded = shouldLoadNextPage({
      pageCount: pages.length,
      hasNoChats,
      isSentinelInView,
      hasReachedEnd,
      isValidating,
      hasReadError: Boolean(readError),
    });
    if (isNextPageNeeded) {
      setSize(pages.length + 1);
    }
  }, [
    hasNoChats,
    hasReachedEnd,
    isSentinelInView,
    isValidating,
    pages.length,
    readError,
    setSize,
  ]);

  const deleteChat = useCallback(
    async (chatId: string): Promise<boolean> => {
      if (inFlightIds.current.has(chatId)) {
        return false;
      }
      inFlightIds.current.add(chatId);
      const removedChat = findChat(data, chatId);
      const toastId = toast.loading(t("deletingChat"));
      await mutate((current) => withoutChat(current, chatId), {
        revalidate: false,
      });

      try {
        await api.chats.remove({ chatId });
        // Idempotent: removes the chat again if a revalidation that began
        // before the server committed has brought it back.
        await mutate((current) => withoutChat(current, chatId), {
          revalidate: false,
        });
        toast.success(t("deleteChatSuccess"), { id: toastId });
        return true;
      } catch (error) {
        // 404 means the chat is already gone, which is what was asked for.
        if (getApiErrorCode(error) === NOT_FOUND_CODE) {
          await mutate((current) => withoutChat(current, chatId), {
            revalidate: false,
          });
          toast.success(t("deleteChatSuccess"), { id: toastId });
          return true;
        }
        if (removedChat) {
          await mutate((current) => withChatRestored(current, removedChat), {
            revalidate: false,
          });
        }
        const errorKey = getApiErrorMessageKey(error);
        if (errorKey) {
          toast.error(t("deleteChatError"), {
            description: tErrors(errorKey),
            id: toastId,
          });
        } else {
          toast.dismiss(toastId);
        }
        // Catch up with whatever the server really holds.
        await mutate();
        return false;
      } finally {
        inFlightIds.current.delete(chatId);
        mutateAll(isProjectChatsKey);
      }
    },
    [data, mutate, mutateAll, t, tErrors]
  );

  return {
    pages,
    loadError: hasNoChats ? readError : undefined,
    isLoading,
    isValidating,
    hasReachedEnd,
    setSentinelInView,
    deleteChat,
  };
};
