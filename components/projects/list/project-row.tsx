"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import type { ProjectDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { formatShortRelativeDate } from "../model/dates";
import type { TextSegment } from "../model/search";
import { ProjectTile } from "../project-tile";
import { Highlight } from "../search/highlight";

type ProjectRowProps = {
  project: ProjectDto;
  now: Date;
  /** The name cut at the search matches. */
  nameSegments?: TextSegment[];
  actions?: ReactNode;
};

/**
 * One row for every width. Below 768px: the tile, the name with the counts under
 * it, the date. From 768px: a table-like row with the description, the counts
 * in columns (from 901px) and actions that take the date's place on hover and
 * keyboard focus; without hover they stay beside it.
 */
export function ProjectRow({
  project,
  now,
  nameSegments,
  actions,
}: ProjectRowProps) {
  const t = useTranslations("projects.redesign");
  const chats = t("chatCount", { count: project.chatCount });
  const files = t("fileCount", { count: project.fileCount });
  const counts = [
    project.chatCount > 0 ? chats : null,
    project.fileCount > 0 ? files : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li
      className={cn(
        "group relative flex min-h-[68px] items-center gap-3.5 py-2.5 pl-4 transition-colors hover:bg-paper-2 max-[359px]:gap-2.5 md:min-h-16 md:border-rule md:border-b md:py-3 md:pr-4 md:last:border-b-0",
        // The menu button brings its own padding to the right edge.
        actions ? "pr-1.5" : "pr-4"
      )}
    >
      <ProjectTile
        className="md:size-10 md:rounded-[11px] md:text-base"
        name={project.name}
        projectId={project.id}
        size="md"
        swatch={project.swatch}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {/* The link covers the whole row; the actions sit above it. */}
        <Link
          className="focus-visible:after:-outline-offset-2 truncate font-medium text-base text-ink leading-tight tracking-[-0.01em] outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-ring md:text-[15px]"
          href={`/projects/${project.id}`}
        >
          {nameSegments ? <Highlight segments={nameSegments} /> : project.name}
        </Link>
        <span className="truncate text-[13px] text-ink-3 md:hidden">
          {counts || t("noChats")}
        </span>
        {project.description ? (
          <span className="truncate text-[13px] text-ink-3 max-md:hidden">
            {project.description}
          </span>
        ) : null}
      </div>
      <span className="w-[13%] whitespace-nowrap text-right text-ink-3 text-sm max-[900px]:hidden">
        {project.chatCount > 0 ? chats : null}
      </span>
      <span className="w-[13%] whitespace-nowrap text-right text-ink-3 text-sm max-[900px]:hidden">
        {project.fileCount > 0 ? files : null}
      </span>
      {/* Positioned over the row link from 768px, so clicks go through it. */}
      <div className="flex shrink-0 items-center justify-end gap-0.5 md:pointer-events-none md:relative md:min-w-24">
        <span
          className={cn(
            "whitespace-nowrap text-[13px] text-ink-3 md:text-sm",
            actions &&
              "md:[@media(hover:hover)]:group-hover:invisible md:[@media(hover:hover)]:group-focus-within:invisible"
          )}
          data-testid="project-date"
        >
          {formatShortRelativeDate(project.lastActivityAt, now, t)}
        </span>
        {actions ? (
          <div className="pointer-events-auto relative z-10 flex items-center md:[@media(hover:hover)]:absolute md:[@media(hover:hover)]:right-0 md:[@media(hover:hover)]:opacity-0 md:[@media(hover:hover)]:group-hover:opacity-100 md:[@media(hover:hover)]:group-focus-within:opacity-100">
            {actions}
          </div>
        ) : null}
      </div>
    </li>
  );
}
