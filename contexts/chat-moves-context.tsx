"use client";

import {
  createContext,
  type ReactNode,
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
  withChatProject,
} from "@/components/projects/move/move-cache";
import { useTranslations } from "@/lib/i18n/translate";

/** The chat on screen and its project, for the sidebar. */
export type OpenChatProject = { chatId: string; projectId: string | null };

type ChatMovesContextValue = {
  /** The project of each chat moved since the layout mounted. */
  movedProjects: ReadonlyMap<string, string | null>;
  moveChat: (move: ChatMove) => Promise<MoveOutcome>;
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
    ReadonlyMap<string, string | null>
  >(new Map());
  const [openChat, setOpenChat] = useState<OpenChatProject | null>(null);

  // The mover is made once: what it calls is read when it calls.
  const latestRef = useRef({ tMove, tErrors, mutate });
  latestRef.current = { tMove, tErrors, mutate };

  const [moveChat] = useState(() =>
    createChatMover({
      update: (chatId, projectId) => api.chats.update({ chatId, projectId }),
      show: (chatId, projectId) => {
        setMovedProjects((current) => new Map(current).set(chatId, projectId));
        latestRef.current.mutate(
          unstable_serialize(getChatHistoryKey),
          (pages?: ChatListDto[]) => withChatProject(pages, chatId, projectId),
          { revalidate: false }
        );
      },
      forget: (chatId) => {
        setMovedProjects((current) => {
          const next = new Map(current);
          next.delete(chatId);
          return next;
        });
      },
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
      onSettled: () => {
        const { mutate: revalidate } = latestRef.current;
        revalidate(unstable_serialize(getChatHistoryKey));
        revalidate(PROJECTS_SWR_KEY);
        revalidate(ARCHIVED_PROJECTS_SWR_KEY);
        revalidate(isProjectChatsKey);
      },
    })
  );

  const value = useMemo(
    () => ({ movedProjects, moveChat, openChat, setOpenChat }),
    [movedProjects, moveChat, openChat]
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
