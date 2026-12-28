"use client";

import { ChevronRight, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import type { ProjectDto } from "@/client/shared/api/types";
import { getMemoryHref } from "@/components/memory/model/scope";
import { useTranslations } from "@/lib/i18n/translate";

import { CapacityBar } from "./capacity-bar";
import { FileRows } from "./file-rows";
import type { ProjectFileList } from "./hooks/use-project-file-list";
import type { PendingUpload } from "./hooks/use-project-uploads";

const CARD_FILE_LIMIT = 5;

type CardProps = {
  title: string;
  actionLabel: string;
  actionIcon: ReactNode;
  onAction: (button: HTMLElement) => void;
  testId: string;
  children: ReactNode;
};

function Card({
  title,
  actionLabel,
  actionIcon,
  onAction,
  testId,
  children,
}: CardProps) {
  return (
    <section
      className="flex flex-col gap-2 rounded-[18px] border border-rule bg-card p-[18px]"
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium text-[15px] text-ink">{title}</h2>
        <button
          aria-label={actionLabel}
          className="flex size-9 items-center justify-center rounded-[10px] text-ink-2 hover:bg-paper-2 hover:text-ink [@media(pointer:coarse)]:size-11"
          onClick={(event) => onAction(event.currentTarget)}
          type="button"
        >
          {actionIcon}
        </button>
      </div>
      {children}
    </section>
  );
}

type ProjectAsideProps = {
  project: ProjectDto;
  /** Null when the memory could not be read. */
  memoryCount: number | null;
  fileList: ProjectFileList;
  pending: PendingUpload[];
  onOpenInstructions: (button: HTMLElement) => void;
  onOpenFiles: (button: HTMLElement) => void;
  onPick: () => void;
};

/** The right column where the content is wide enough; another card stacks under these. */
export function ProjectAside({
  project,
  memoryCount,
  fileList,
  pending,
  onOpenInstructions,
  onOpenFiles,
  onPick,
}: ProjectAsideProps) {
  const t = useTranslations("projects.home");
  const tMemory = useTranslations("memory");
  const { files } = fileList;
  const hidden = files.length - CARD_FILE_LIMIT;

  return (
    <aside className="@min-[51rem]:flex hidden @min-[51rem]:flex-col @min-[51rem]:gap-3">
      <Card
        actionIcon={<Pencil aria-hidden="true" className="size-4" />}
        actionLabel={t("editInstructions")}
        onAction={onOpenInstructions}
        testId="instructions-card"
        title={t("instructions")}
      >
        <p className="line-clamp-5 whitespace-pre-line text-ink-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
          {project.instructions || t("instructionsHint")}
        </p>
      </Card>
      <Card
        actionIcon={<Plus aria-hidden="true" className="size-[18px]" />}
        actionLabel={t("addFiles")}
        onAction={onPick}
        testId="files-card"
        title={t("files")}
      >
        {files.length === 0 && pending.length === 0 ? (
          <p className="text-ink-3 text-sm">{t("filesEmpty")}</p>
        ) : (
          <>
            <FileRows
              fileList={fileList}
              limit={CARD_FILE_LIMIT}
              pending={pending}
            />
            <CapacityBar files={files} />
          </>
        )}
        <button
          className="min-h-9 self-start text-ink text-sm underline decoration-rule-strong underline-offset-4 [@media(pointer:coarse)]:min-h-11"
          onClick={(event) => onOpenFiles(event.currentTarget)}
          type="button"
        >
          {hidden > 0 ? t("moreFiles", { count: hidden }) : t("allFiles")}
        </button>
      </Card>
      {memoryCount === null ? null : (
        <Link
          className="flex items-center gap-3 rounded-[18px] border border-rule bg-card p-[18px] hover:bg-paper-2"
          data-testid="memory-card"
          href={getMemoryHref(project.id)}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="font-medium text-[15px] text-ink">
              {tMemory("title")}
            </span>
            <span className="text-ink-3 text-sm">
              {memoryCount > 0
                ? tMemory("factCount", { count: memoryCount })
                : tMemory("empty")}
            </span>
          </span>
          <ChevronRight aria-hidden="true" className="size-4 text-ink-3" />
        </Link>
      )}
    </aside>
  );
}
