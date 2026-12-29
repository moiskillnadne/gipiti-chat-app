"use client";

import {
  Archive,
  ArchiveRestore,
  MoreHorizontal,
  Palette,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import { useRef } from "react";
import type { ProjectDto } from "@/client/shared/api/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslations } from "@/lib/i18n/translate";

export type RowHandlers = {
  onTogglePin: (project: ProjectDto) => void;
  onRename: (project: ProjectDto, returnFocusTo: HTMLElement | null) => void;
  onArchive: (project: ProjectDto) => void;
  onDelete: (project: ProjectDto, returnFocusTo: HTMLElement | null) => void;
  onRestore: (project: ProjectDto) => void;
};

type RowActionsProps = {
  project: ProjectDto;
  handlers: RowHandlers;
};

export const ICON_BUTTON_CLASS =
  "relative flex size-11 shrink-0 items-center justify-center rounded-[12px] text-ink-2 transition-colors hover:bg-paper-3 hover:text-ink md:size-9 md:[@media(hover:none)]:size-11";

const ITEM_CLASS = "min-h-11 gap-3 rounded-[10px] px-3 text-[15px]";

/** The buttons of an active project's row: pin (desktop) and the menu. */
export function RowActions({ project, handlers }: RowActionsProps) {
  const t = useTranslations("projects.redesign");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // After an item the focus is moved by the dialog it opens or to where the
  // row goes; the closing menu must not pull it back.
  const isItemChosen = useRef(false);
  const choose = (act: () => void): void => {
    isItemChosen.current = true;
    act();
  };
  const PinIcon = project.pinned ? PinOff : Pin;
  const name = { name: project.name };

  return (
    <>
      <button
        className={`${ICON_BUTTON_CLASS} max-md:hidden`}
        onClick={() => handlers.onTogglePin(project)}
        type="button"
      >
        <PinIcon aria-hidden="true" className="size-4" />
        <span className="sr-only">
          {t(project.pinned ? "unpinNamed" : "pinNamed", name)}
        </span>
      </button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            className={ICON_BUTTON_CLASS}
            data-project-menu={project.id}
            ref={menuButtonRef}
            type="button"
          >
            <MoreHorizontal aria-hidden="true" className="size-4" />
            <span className="sr-only">{t("actions", name)}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-60 rounded-[18px] p-2"
          onCloseAutoFocus={(event) => {
            if (isItemChosen.current) {
              event.preventDefault();
              isItemChosen.current = false;
            }
          }}
        >
          <DropdownMenuItem
            className={ITEM_CLASS}
            onSelect={() => choose(() => handlers.onTogglePin(project))}
          >
            <PinIcon aria-hidden="true" />
            {t(project.pinned ? "unpin" : "pin")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={ITEM_CLASS}
            onSelect={() =>
              choose(() => handlers.onRename(project, menuButtonRef.current))
            }
          >
            <Palette aria-hidden="true" />
            {t("rename")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={ITEM_CLASS}
            onSelect={() => choose(() => handlers.onArchive(project))}
          >
            <Archive aria-hidden="true" />
            {t("moveToArchive")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={`${ITEM_CLASS} text-danger-ink focus:text-danger-ink`}
            onSelect={() =>
              choose(() => handlers.onDelete(project, menuButtonRef.current))
            }
          >
            <Trash2 aria-hidden="true" />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** The buttons of an archived project's row. */
export function ArchivedRowActions({ project, handlers }: RowActionsProps) {
  const t = useTranslations("projects.redesign");
  const name = { name: project.name };

  return (
    <>
      <button
        className={ICON_BUTTON_CLASS}
        onClick={() => handlers.onRestore(project)}
        title={t("restore")}
        type="button"
      >
        <ArchiveRestore aria-hidden="true" className="size-4" />
        <span className="sr-only">{t("restoreNamed", name)}</span>
      </button>
      <button
        className={ICON_BUTTON_CLASS}
        onClick={(event) => handlers.onDelete(project, event.currentTarget)}
        title={t("delete")}
        type="button"
      >
        <Trash2 aria-hidden="true" className="size-4" />
        <span className="sr-only">{t("deleteNamed", name)}</span>
      </button>
    </>
  );
}
