"use client";

import {
  FolderMinus,
  MessageCircle,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import Link from "next/link";

import type { ChatDto } from "@/client/shared/api/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslations } from "@/lib/i18n/translate";

import { formatLongRelativeDate } from "../model/dates";

const ITEM_CLASS = "min-h-11 gap-3 rounded-[10px] px-3 text-[15px]";

type ProjectChatRowProps = {
  chat: ChatDto;
  now: Date;
  onRemove: (chat: ChatDto) => void;
  onDelete: (chatId: string) => void;
};

export function ProjectChatRow({
  chat,
  now,
  onRemove,
  onDelete,
}: ProjectChatRowProps) {
  const t = useTranslations("projects.home");
  const tList = useTranslations("projects.redesign");

  return (
    <li
      className="relative flex min-h-14 items-center gap-3 border-rule border-b py-1.5 pl-1 last:border-b-0 hover:bg-paper-2"
      data-testid="project-chat"
    >
      <MessageCircle
        aria-hidden="true"
        className="size-[18px] shrink-0 text-ink-3"
        strokeWidth={1.6}
      />
      <span className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-3">
        <Link
          className="focus-visible:after:-outline-offset-2 truncate text-[15px] text-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-ring md:flex-1"
          href={`/chat/${chat.id}`}
        >
          {chat.title}
        </Link>
        <span className="shrink-0 text-[13px] text-ink-3">
          {formatLongRelativeDate(
            chat.lastMessageAt ?? chat.createdAt,
            now,
            tList
          )}
        </span>
      </span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            className="relative z-10 flex size-11 shrink-0 items-center justify-center rounded-[12px] text-ink-2 hover:bg-paper-3 hover:text-ink md:size-9 md:[@media(pointer:coarse)]:size-11"
            type="button"
          >
            <MoreHorizontal aria-hidden="true" className="size-4" />
            <span className="sr-only">
              {t("chatActions", { name: chat.title })}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 rounded-[18px] p-2">
          <DropdownMenuItem
            className={ITEM_CLASS}
            onSelect={() => onRemove(chat)}
          >
            <FolderMinus aria-hidden="true" />
            {t("removeFromProject")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={`${ITEM_CLASS} text-danger-ink focus:text-danger-ink`}
            onSelect={() => onDelete(chat.id)}
          >
            <Trash2 aria-hidden="true" />
            {tList("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
