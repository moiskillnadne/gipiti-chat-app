"use client";

import { Brain, Files, type LucideIcon, ScrollText } from "lucide-react";
import Link from "next/link";

import type { ProjectDto } from "@/client/shared/api/types";
import { getMemoryHref } from "@/components/memory/model/scope";
import { useTranslations } from "@/lib/i18n/translate";

type TileProps = {
  Icon: LucideIcon;
  label: string;
  value: string;
  testId: string;
};

const TILE_CLASS =
  "flex min-w-0 flex-col items-start gap-2.5 rounded-[14px] border border-rule bg-card p-3 text-left hover:bg-paper-2 max-[359px]:gap-1.5 max-[359px]:p-2";

function TileContent({ Icon, label, value }: Omit<TileProps, "testId">) {
  return (
    <>
      <Icon aria-hidden="true" className="size-5 text-ink" strokeWidth={1.6} />
      <span className="flex w-full min-w-0 flex-col">
        <span className="truncate font-medium text-ink text-sm max-[359px]:text-[13px]">
          {label}
        </span>
        <span className="truncate text-[13px] text-ink-3 max-[359px]:text-xs">
          {value}
        </span>
      </span>
    </>
  );
}

function Tile({
  testId,
  onClick,
  ...content
}: TileProps & { onClick: (button: HTMLElement) => void }) {
  return (
    <button
      className={TILE_CLASS}
      data-testid={testId}
      onClick={(event) => onClick(event.currentTarget)}
      type="button"
    >
      <TileContent {...content} />
    </button>
  );
}

type ProjectTilesProps = {
  project: ProjectDto;
  fileCount: number;
  /** Null when the memory could not be read. */
  memoryCount: number | null;
  onOpenInstructions: (button: HTMLElement) => void;
  onOpenFiles: (button: HTMLElement) => void;
};

/** Where the content is too narrow for two columns the side cards are tiles. */
export function ProjectTiles({
  project,
  fileCount,
  memoryCount,
  onOpenInstructions,
  onOpenFiles,
}: ProjectTilesProps) {
  const t = useTranslations("projects.home");
  const tList = useTranslations("projects.redesign");
  const tMemory = useTranslations("memory");

  return (
    <div className="grid @min-[51rem]:hidden auto-cols-fr grid-flow-col gap-2">
      <Tile
        Icon={ScrollText}
        label={t("instructions")}
        onClick={onOpenInstructions}
        testId="instructions-tile"
        value={t(
          project.instructions ? "instructionsSet" : "instructionsUnset"
        )}
      />
      <Tile
        Icon={Files}
        label={t("files")}
        onClick={onOpenFiles}
        testId="files-tile"
        value={
          fileCount > 0
            ? tList("fileCount", { count: fileCount })
            : t("noFiles")
        }
      />
      {memoryCount === null ? null : (
        <Link
          className={TILE_CLASS}
          data-testid="memory-tile"
          href={getMemoryHref(project.id)}
        >
          <TileContent
            Icon={Brain}
            label={tMemory("title")}
            value={
              memoryCount > 0
                ? tMemory("factCount", { count: memoryCount })
                : tMemory("empty")
            }
          />
        </Link>
      )}
    </div>
  );
}
