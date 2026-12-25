"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { track } from "@/client/shared/analytics/analytics";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
  getApiErrorReason,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  ARCHIVED_PROJECTS_SWR_KEY,
  getChatHistoryKey,
  isProjectChatsKey,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { ChatListDto } from "@/client/shared/api/types";
import {
  type ChatMove,
  createChatMover,
  type MoveOutcome,
} from "@/components/projects/move/chat-mover";
import {
  getMoveDirection,
  type MovedProject,
  recordMove,
  withChatProject,
} from "@/components/projects/move/move-cache";
import { useTranslations } from "@/lib/i18n/translate";

/** The chat on screen and its project, for the sidebar. */
export type OpenChatProject = { chatId: string; projectId: string | null };

type ChatMovesContextValue = {
  /** Each chat moved since the layout mounted. */
  movedProjects: ReadonlyMap<string, MovedProject>;
  moveChat: (move: ChatMove) => Promise<MoveOutcome>;
  forgetMove: (chatId: string) => void;
  /** Reads again what moves change: for a batch that settles once. */
  revalidateMoved: () => void;
  openChat: OpenChatProject | null;
  setOpenChat: (openChat: OpenChatProject | null) => void;
};

const ChatMovesContext = createContext<ChatMovesContextValue | undefined>(
  undefined
);

/**
 * Where chats are moved between projects, above both the chat page and the
 * sidebar, so that a move made in one shows in the other.
 */
export function ChatMovesProvider({ children }: { children: ReactNode }) {
  const tMove = useTranslations("chat.projectMove");
  const tErrors = useTranslations("errors");
  const { mutate } = useSWRConfig();
  const [movedProjects, setMovedProjects] = useState<
    ReadonlyMap<string, MovedProject>
  >(new Map());
  const [openChat, setOpenChat] = useState<OpenChatProject | null>(null);

  // The mover is made once: what it calls is read when it calls.
  const latestRef = useRef({ tMove, tErrors, mutate });
  latestRef.current = { tMove, tErrors, mutate };

  const forgetMove = useCallback((chatId: string): void => {
    setMovedProjects((current) => {
      if (!current.has(chatId)) {
        return current;
      }
      const next = new Map(current);
      next.delete(chatId);
      return next;
    });
  }, []);

  const revalidateMoved = useCallback((): void => {
    const { mutate: revalidate } = latestRef.current;
    revalidate(unstable_serialize(getChatHistoryKey));
    revalidate(PROJECTS_SWR_KEY);
    revalidate(ARCHIVED_PROJECTS_SWR_KEY);
    revalidate(isProjectChatsKey);
  }, []);

  const [runMove] = useState(() =>
    createChatMover({
      update: (chatId, projectId) => api.chats.update({ chatId, projectId }),
      show: (chatId, projectId) => {
        setMovedProjects((current) => {
          const moved = current.get(chatId);
          return moved
            ? new Map(current).set(chatId, { ...moved, to: projectId })
            : current;
        });
        latestRef.current.mutate(
          unstable_serialize(getChatHistoryKey),
          (pages?: ChatListDto[]) => withChatProject(pages, chatId, projectId),
          { revalidate: false }
        );
      },
      forget: forgetMove,
      onMoved: (fromProjectId, toProjectId) => {
        const direction = getMoveDirection(fromProjectId, toProjectId);
        if (direction) {
          track("chat_moved_to_project", { direction });
        }
      },
      onFailed: (error) => {
        const texts = latestRef.current;
        if (getApiErrorCode(error) === "NOT_FOUND") {
          toast.error(texts.tMove("notFound"));
          return;
        }
        if (getApiErrorReason(error) === "project_archived") {
          toast.error(texts.tMove("archived"));
          return;
        }
        const errorKey = getApiErrorMessageKey(error);
        toast.error(texts.tMove("failed"), {
          description: errorKey ? texts.tErrors(errorKey) : undefined,
        });
      },
      onSettled: () => revalidateMoved(),
    })
  );

  const moveChat = useCallback(
    (move: ChatMove): Promise<MoveOutcome> => {
      const { chatId, fromProjectId, toProjectId } = move;
      setMovedProjects((current) =>
        new Map(current).set(
          chatId,
          recordMove(current.get(chatId), fromProjectId, toProjectId)
        )
      );
      return runMove(move);
    },
    [runMove]
  );

  const value = useMemo(
    () => ({
      movedProjects,
      moveChat,
      forgetMove,
      revalidateMoved,
      openChat,
      setOpenChat,
    }),
    [movedProjects, moveChat, forgetMove, revalidateMoved, openChat]
  );

  return (
    <ChatMovesContext.Provider value={value}>
      {children}
    </ChatMovesContext.Provider>
  );
}

export function useChatMoves(): ChatMovesContextValue {
  const context = useContext(ChatMovesContext);
  if (context === undefined) {
    throw new Error("useChatMoves must be used within a ChatMovesProvider");
  }
  return context;
}
