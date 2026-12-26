"use client";

import type { ReactNode } from "react";
import { ChatSessionContext } from "@/components/projects/chat/chat-session-context";
import { useChatProjectState } from "@/components/projects/chat/use-chat-project-state";
import { ProjectContext } from "./project-context";

type ChatProjectProviderProps = {
  children: ReactNode;
  chatId: string;
  /** The server has the chat. */
  isStored: boolean;
  /** The project of the stored chat's row. */
  initialProjectId: string | null;
};

/**
 * The project of one chat: mounted by the chat pages, keyed like
 * `ModelProvider`, it gives `useProject()` that chat's project.
 */
export function ChatProjectProvider({
  children,
  ...options
}: ChatProjectProviderProps) {
  const { value, session } = useChatProjectState(options);

  return (
    <ChatSessionContext.Provider value={session}>
      <ProjectContext.Provider value={value}>
        {children}
      </ProjectContext.Provider>
    </ChatSessionContext.Provider>
  );
}
