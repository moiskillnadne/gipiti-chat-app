"use client";

import { SquarePen } from "lucide-react";
import { memo } from "react";

import { HEADER_BUTTON_CLASS_NAME } from "@/components/header-button";
import { ProjectChip } from "@/components/project-chip";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { useNewChat } from "@/components/use-new-chat";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

type ChatHeaderProps = {
  /** A chat with no messages is already a new one. */
  hasMessages: boolean;
  onFocusComposer: () => void;
};

function PureChatHeader({ hasMessages, onFocusComposer }: ChatHeaderProps) {
  const tSidebar = useTranslations("chat.sidebar");
  const openNewChat = useNewChat();

  return (
    <header className="sticky top-0 z-10 flex items-center gap-2 bg-paper/85 p-3 backdrop-blur-md md:px-6">
      <SidebarToggle
        className={cn(HEADER_BUTTON_CLASS_NAME, "text-ink max-md:text-ink")}
      />
      <ProjectChip onRemoved={onFocusComposer} />
      <button
        aria-disabled={!hasMessages || undefined}
        aria-label={tSidebar("newChat")}
        className={cn(
          HEADER_BUTTON_CLASS_NAME,
          "ml-auto aria-disabled:cursor-default aria-disabled:text-ink-4 aria-disabled:active:scale-100 aria-disabled:hover:bg-transparent max-md:aria-disabled:hover:bg-white"
        )}
        data-testid="header-new-chat-button"
        onClick={hasMessages ? openNewChat : undefined}
        title={tSidebar("newChat")}
        type="button"
      >
        <SquarePen
          aria-hidden="true"
          className="size-[17px] max-md:size-[19px]"
          strokeWidth={1.7}
        />
      </button>
    </header>
  );
}

export const ChatHeader = memo(PureChatHeader);
