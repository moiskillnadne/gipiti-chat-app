"use client";

import type { ReactNode } from "react";
import { ChatSessionContext } from "@/components/projects/chat/chat-session-context";
import { useChatProjectState } from "@/components/projects/chat/use-chat-project-state";
import { ProjectContext } from "./project-context";
import { useIsProjectsRedesign } from "./projects-redesign-context";

type ChatProjectProviderProps = {
  children: ReactNode;
  chatId: string;
  /** The server has the chat. */
  isStored: boolean;
  /** The project of the stored chat's row. */
  initialProjectId: string | null;
};

const BoundChatProject = ({
  children,
  ...options
}: ChatProjectProviderProps) => {
  const { value, session } = useChatProjectState(options);

  return (
    <ChatSessionContext.Provider value={session}>
      <ProjectContext.Provider value={value}>
        {children}
      </ProjectContext.Provider>
    </ChatSessionContext.Provider>
  );
};

/**
 * The project of one chat, in the redesign: mounted by the chat pages, keyed
 * like `ModelProvider`, it gives `useProject()` that chat's project. With the
 * flag off it adds nothing.
 */
export function ChatProjectProvider(props: ChatProjectProviderProps) {
  const isRedesign = useIsProjectsRedesign();

  return isRedesign ? <BoundChatProject {...props} /> : props.children;
}
