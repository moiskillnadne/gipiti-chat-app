"use client";

import { FolderInput } from "lucide-react";
import { useState } from "react";

import type { ChatDto } from "@/client/shared/api/types";
import { DeleteChatDialog } from "@/components/delete-chat-dialog";
import { useChatHistory } from "@/components/use-chat-history";
import { useChatMoves } from "@/contexts/chat-moves-context";
import { useTranslations } from "@/lib/i18n/translate";

import { ListSkeleton, LoadError } from "../list/load-states";
import type { ProjectChats as ProjectChatsState } from "./hooks/use-project-chats";
import { ProjectChatRow } from "./project-chat-row";

type ProjectChatsProps = {
  projectId: string;
  isArchived: boolean;
  list: ProjectChatsState;
  onAddChats: (returnFocusTo: HTMLElement) => void;
  hasMemory: boolean;
};

/** The chats of the project, newest activity first. */
export function ProjectChats({
  projectId,
  isArchived,
  list,
  onAddChats,
  hasMemory,
}: ProjectChatsProps) {
  const t = useTranslations("projects.home");
  const { moveChat } = useChatMoves();
  const { deleteChat } = useChatHistory();
  const [deletedId, setDeletedId] = useState<string | null>(null);
  const { chats } = list;
  const now = new Date();

  const removeFromProject = (chat: ChatDto): void => {
    moveChat({
      chatId: chat.id,
      fromProjectId: projectId,
      toProjectId: null,
    });
  };
  const confirmDelete = async (): Promise<void> => {
    if (!deletedId) {
      return;
    }
    const chatId = deletedId;
    setDeletedId(null);
    list.setHidden(chatId, true);
    if (!(await deleteChat(chatId))) {
      list.setHidden(chatId, false);
    }
  };

  const renderList = () => {
    if (!chats) {
      return list.hasError ? (
        <LoadError message={t("chatsLoadFailed")} onRetry={list.reload} />
      ) : (
        <ListSkeleton />
      );
    }
    if (chats.length === 0) {
      return (
        <p className="py-3 text-ink-3 text-sm">
          {t(isArchived ? "chatsEmptyArchived" : "chatsEmpty")}
        </p>
      );
    }

    return (
      <ul>
        {chats.map((chat) => (
          <ProjectChatRow
            chat={chat}
            key={chat.id}
            now={now}
            onDelete={setDeletedId}
            onRemove={removeFromProject}
          />
        ))}
      </ul>
    );
  };

  return (
    <section aria-label={t("chats")} className="flex flex-col gap-1">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.1em]">
          {t("chats")}
        </h2>
        {isArchived ? null : (
          <button
            className="flex min-h-11 items-center gap-2 rounded-[10px] px-2 font-medium text-ink-2 text-sm hover:bg-paper-2 max-md:hidden"
            onClick={(event) => onAddChats(event.currentTarget)}
            type="button"
          >
            <FolderInput aria-hidden="true" className="size-4" />
            {t("addFromHistory")}
          </button>
        )}
      </div>
      {renderList()}
      {list.hasMore ? (
        <button
          className="min-h-11 self-center rounded-[10px] px-4 text-ink text-sm underline decoration-rule-strong underline-offset-4 disabled:opacity-50"
          disabled={list.isLoadingMore}
          onClick={list.loadMore}
          type="button"
        >
          {t("showMore")}
        </button>
      ) : null}
      {list.hasMoreFailed ? (
        <p className="text-center text-danger-ink text-sm" role="alert">
          {t("chatsLoadFailed")}
        </p>
      ) : null}
      <DeleteChatDialog
        isOpen={deletedId !== null}
        keepsFacts={hasMemory}
        onConfirm={confirmDelete}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setDeletedId(null);
          }
        }}
      />
    </section>
  );
}
