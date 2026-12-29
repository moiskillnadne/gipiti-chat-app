"use client";

import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  FolderInput,
  MoreHorizontal,
  Palette,
  Pin,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRef } from "react";

import type { ProjectDto } from "@/client/shared/api/types";
import { SidebarToggle } from "@/components/sidebar-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

const BUTTON_CLASS =
  "relative flex size-11 shrink-0 items-center justify-center rounded-[12px] border border-rule bg-card text-ink md:size-10 md:border-0 md:bg-transparent md:hover:bg-paper-2 md:[@media(pointer:coarse)]:size-11";

const ITEM_CLASS = "min-h-11 gap-3 rounded-[10px] px-3 text-[15px]";

export type ProjectMenuHandlers = {
  onTogglePin: () => void;
  onRename: (returnFocusTo: HTMLElement | null) => void;
  onAddChats: (returnFocusTo: HTMLElement | null) => void;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: (returnFocusTo: HTMLElement | null) => void;
};

type ProjectHeaderProps = {
  project: ProjectDto;
  handlers: ProjectMenuHandlers;
};

/** The way back, the pin and the project's menu. */
export function ProjectHeader({ project, handlers }: ProjectHeaderProps) {
  const t = useTranslations("projects.redesign");
  const tHome = useTranslations("projects.home");
  const { open } = useSidebar();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // After an item the focus belongs to what it opens.
  const isItemChosen = useRef(false);
  const choose = (act: () => void): void => {
    isItemChosen.current = true;
    act();
  };
  const name = { name: project.name };

  return (
    <header className="flex items-center gap-2 px-4 py-3 md:border-rule md:border-b md:px-6 md:py-2">
      {open ? null : <SidebarToggle className="size-10 max-md:hidden" />}
      <Link
        aria-label={t("backToProjects")}
        className={cn(BUTTON_CLASS, "md:w-auto md:gap-1.5 md:px-2")}
        href="/projects"
      >
        <ArrowLeft aria-hidden="true" className="size-5 md:size-4" />
        <span className="text-ink-2 text-sm max-md:hidden">
          {tHome("allProjects")}
        </span>
      </Link>
      <span className="flex-1" />
      {project.isArchived ? null : (
        <button
          aria-pressed={project.pinned}
          className={BUTTON_CLASS}
          onClick={handlers.onTogglePin}
          type="button"
        >
          <Pin
            aria-hidden="true"
            className={cn(
              "size-[18px]",
              project.pinned && "fill-current text-citrus-deep"
            )}
          />
          <span className="sr-only">
            {t(project.pinned ? "unpinNamed" : "pinNamed", name)}
          </span>
        </button>
      )}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button className={BUTTON_CLASS} ref={menuButtonRef} type="button">
            <MoreHorizontal aria-hidden="true" className="size-5" />
            <span className="sr-only">{t("actions", name)}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-64 rounded-[18px] p-2"
          onCloseAutoFocus={(event) => {
            if (isItemChosen.current) {
              event.preventDefault();
              isItemChosen.current = false;
            }
          }}
        >
          <DropdownMenuItem
            className={ITEM_CLASS}
            onSelect={() =>
              choose(() => handlers.onRename(menuButtonRef.current))
            }
          >
            <Palette aria-hidden="true" />
            {t("rename")}
          </DropdownMenuItem>
          {project.isArchived ? null : (
            <DropdownMenuItem
              className={ITEM_CLASS}
              onSelect={() =>
                choose(() => handlers.onAddChats(menuButtonRef.current))
              }
            >
              <FolderInput aria-hidden="true" />
              {tHome("addChats")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={ITEM_CLASS}
            onSelect={
              project.isArchived ? handlers.onRestore : handlers.onArchive
            }
          >
            {project.isArchived ? (
              <ArchiveRestore aria-hidden="true" />
            ) : (
              <Archive aria-hidden="true" />
            )}
            {project.isArchived ? tHome("restore") : t("moveToArchive")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={`${ITEM_CLASS} text-danger-ink focus:text-danger-ink`}
            onSelect={() =>
              choose(() => handlers.onDelete(menuButtonRef.current))
            }
          >
            <Trash2 aria-hidden="true" />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
