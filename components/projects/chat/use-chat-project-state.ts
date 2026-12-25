"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import { trackOnce } from "@/client/shared/analytics/track-once";
import { api } from "@/client/shared/api/orpc-client";
import { useChatMoves } from "@/contexts/chat-moves-context";
import {
  type ProjectContextValue,
  useProject,
} from "@/contexts/project-context";
import { isValidUUID } from "@/lib/utils";

import {
  buildChatPath,
  isPathOfChat,
  PROJECT_PARAM,
  withProjectParam,
} from "./address";
import type { ChatSession } from "./chat-session-context";
import { createChatStorage } from "./chat-storage";
import { useUnlistedProject } from "./use-unlisted-project";

type ChatProjectStateOptions = {
  chatId: string;
  /** The server has the chat. */
  isStored: boolean;
  /** The project of the stored chat's row. */
  initialProjectId: string | null;
};

type ChatProjectState = {
  value: ProjectContextValue;
  session: ChatSession;
};

/** Keeps the query of the address in step, on this chat's page only. */
const replaceProjectInAddress = (
  chatId: string,
  projectId: string | null
): void => {
  const { pathname, search, hash } = window.location;
  if (!isPathOfChat(pathname, chatId)) {
    return;
  }
  const current = `${pathname}${search}${hash}`;
  const next = withProjectParam(current, projectId);
  if (next !== current) {
    window.history.replaceState({}, "", next);
  }
};

/**
 * The project of one chat: what `useProject()` answers on its page, and how its
 * sends move the address and the chat from "not stored" to "stored".
 */
export const useChatProjectState = ({
  chatId,
  isStored,
  initialProjectId,
}: ChatProjectStateOptions): ChatProjectState => {
  const parent = useProject();
  const { movedProjects, moveChat, setOpenChat } = useChatMoves();
  const searchParams = useSearchParams();
  // The choice the page holds while no move says otherwise. Read once: the
  // address changes later without a navigation.
  const [localProjectId, setLocalProjectId] = useState(() => {
    if (isStored) {
      return initialProjectId;
    }
    const requested = searchParams.get(PROJECT_PARAM);
    return requested && isValidUUID(requested) ? requested : null;
  });

  const movedProjectId = movedProjects.get(chatId);
  const currentProjectId =
    movedProjectId === undefined ? localProjectId : movedProjectId;
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;

  const [storage] = useState(() =>
    createChatStorage(isStored, {
      findIsStored: () =>
        api.chats.get({ chatId }).then(
          () => true,
          () => false
        ),
      onStored: () => {
        replaceProjectInAddress(chatId, null);
        if (currentProjectIdRef.current) {
          trackOnce(`project_chat_started:${chatId}`, () =>
            track("project_chat_started", {})
          );
        }
      },
    })
  );

  const { project: unlisted, isMissing } = useUnlistedProject(
    currentProjectId,
    parent.projects,
    parent.isLoading
  );
  const isStoredNow = storage.getStatus() === "stored";
  // A new chat takes no archived or unknown project; a stored one keeps an
  // archived project and loses only a deleted one.
  const isDropped = isMissing || (!isStoredNow && !!unlisted?.isArchived);

  useEffect(() => {
    if (isDropped) {
      currentProjectIdRef.current = null;
      setLocalProjectId(null);
      replaceProjectInAddress(chatId, null);
    }
  }, [chatId, isDropped]);

  useEffect(() => {
    if (isStored) {
      replaceProjectInAddress(chatId, null);
    }
  }, [chatId, isStored]);

  useEffect(() => {
    setOpenChat({ chatId, projectId: currentProjectId });
    return () => setOpenChat(null);
  }, [chatId, currentProjectId, setOpenChat]);

  const setProjectId = useMemo(
    () =>
      (projectId: string | null): void => {
        const fromProjectId = currentProjectIdRef.current;
        if (projectId === fromProjectId) {
          return;
        }
        currentProjectIdRef.current = projectId;
        const chooseHere = (): void => {
          setLocalProjectId(projectId);
          replaceProjectInAddress(chatId, projectId);
        };
        if (storage.getStatus() === "draft") {
          chooseHere();
          return;
        }
        moveChat({
          chatId,
          fromProjectId,
          toProjectId: projectId,
          whenStored: storage.whenStored,
        }).then(({ isStored: isMoved }) => {
          if (!isMoved) {
            chooseHere();
          }
        });
      },
    [chatId, moveChat, storage]
  );

  const session = useMemo(
    () => ({
      sendStarted: storage.sendStarted,
      sendAccepted: storage.sendAccepted,
      sendFailed: storage.sendFailed,
      showChatAddress: (id: string): void => {
        const projectId =
          storage.getStatus() === "stored" ? null : currentProjectIdRef.current;
        window.history.replaceState({}, "", buildChatPath(id, projectId));
      },
    }),
    [storage]
  );

  const value = useMemo(
    () => ({
      ...parent,
      currentProjectId,
      setProjectId,
      projects:
        unlisted && !isDropped
          ? [...parent.projects, unlisted]
          : parent.projects,
    }),
    [parent, currentProjectId, setProjectId, unlisted, isDropped]
  );

  return { value, session };
};
