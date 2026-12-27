"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import { trackOnce } from "@/client/shared/analytics/track-once";
import { api } from "@/client/shared/api/orpc-client";
import { applyMovedProject } from "@/components/projects/move/move-cache";
import { useChatMoves } from "@/contexts/chat-moves-context";
import {
  type ProjectContextValue,
  useProject,
} from "@/contexts/project-context";
import { isValidUUID } from "@/lib/utils";

import { buildChatPath, isPathOfChat, PROJECT_PARAM } from "./address";
import type { ChatSession } from "./chat-session-context";
import { createChatStorage } from "./chat-storage";
import { confirmSentProject } from "./confirm-sent-project";
import {
  dropProjectFromChatAddress,
  rewriteProjectParam,
  showPickedProject,
} from "./project-in-address";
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
  const { movedProjects, moveChat, forgetMove, setOpenChat } = useChatMoves();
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

  const currentProjectId = applyMovedProject(
    movedProjects.get(chatId),
    localProjectId
  );
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;
  const movedProjectsRef = useRef(movedProjects);
  movedProjectsRef.current = movedProjects;
  /** The project the last send carried. */
  const sentProjectIdRef = useRef<string | null>(null);

  const [storage] = useState(() =>
    createChatStorage(isStored, {
      findIsStored: () =>
        api.chats.get({ chatId }).then(
          () => true,
          () => false
        ),
      onStored: () => {
        dropProjectFromChatAddress(chatId);
        if (!sentProjectIdRef.current) {
          return;
        }
        confirmSentProject({
          readProjectId: async () =>
            (await api.chats.get({ chatId })).projectId,
          hasMove: () => movedProjectsRef.current.has(chatId),
          adopt: setLocalProjectId,
          countStarted: () =>
            trackOnce(`project_chat_started:${chatId}`, () =>
              track("project_chat_started", {})
            ),
        });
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
      forgetMove(chatId);
      if (isPathOfChat(window.location.pathname, chatId)) {
        rewriteProjectParam(null);
      }
    }
  }, [chatId, isDropped, forgetMove]);

  // `searchParams` changes when Next commits an address it was told of, which it
  // then writes itself. For a quick answer that comes after `onStored` and puts
  // the project back, so the stored chat drops it again.
  useEffect(() => {
    const isInAddress = searchParams.has(PROJECT_PARAM);
    if (isInAddress && (isStored || storage.getStatus() === "stored")) {
      dropProjectFromChatAddress(chatId);
    }
  }, [chatId, isStored, searchParams, storage]);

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
          showPickedProject(chatId, projectId);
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
      sendStarted: (): void => {
        sentProjectIdRef.current = currentProjectIdRef.current;
        storage.sendStarted();
      },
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
