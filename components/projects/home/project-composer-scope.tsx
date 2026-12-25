"use client";

import { type ReactNode, useMemo } from "react";

import { buildChatPath } from "@/components/projects/chat/address";
import {
  ChatSessionContext,
  useChatSession,
} from "@/components/projects/chat/chat-session-context";
import { toast } from "@/components/toast";
import { ProjectContext, useProject } from "@/contexts/project-context";
import { stashComposerAttachments } from "@/lib/chat/composer-handoff";
import { releaseDraftChatId } from "@/lib/chat/project-handover";
import type { Attachment } from "@/lib/types";

type ProjectComposerScopeProps = {
  children: ReactNode;
  projectId: string;
  chatId: string;
  attachments: Attachment[];
  uploadsPendingRef: { current: boolean };
  uploadPendingText: string;
  onLeave: (href: string) => void;
};

/**
 * What the composer reads on a project page: its project is this one, and a
 * send leaves the address alone (a navigation follows). Another project picked
 * in «+» takes the unsent content to a new chat there.
 */
export function ProjectComposerScope({
  children,
  projectId,
  chatId,
  attachments,
  uploadsPendingRef,
  uploadPendingText,
  onLeave,
}: ProjectComposerScopeProps) {
  const parent = useProject();
  const baseSession = useChatSession();
  const session = useMemo(
    () => ({
      ...baseSession,
      showChatAddress: (): void => {
        // The address changes with the navigation to the chat.
      },
    }),
    [baseSession]
  );
  const value = {
    ...parent,
    currentProjectId: projectId,
    setProjectId: (nextProjectId: string | null): void => {
      if (nextProjectId === projectId) {
        return;
      }
      if (uploadsPendingRef.current) {
        toast({ type: "error", description: uploadPendingText });
        return;
      }
      // The draft is saved under the chat's id already.
      stashComposerAttachments(chatId, attachments);
      releaseDraftChatId(projectId, chatId);
      onLeave(buildChatPath(chatId, nextProjectId));
    },
  };

  return (
    <ChatSessionContext.Provider value={session}>
      <ProjectContext.Provider value={value}>
        {children}
      </ProjectContext.Provider>
    </ChatSessionContext.Provider>
  );
}
