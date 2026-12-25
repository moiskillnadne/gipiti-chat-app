import Link from "next/link";

import type { ChatDto, ProjectDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { formatLongRelativeDate } from "../model/dates";
import { splitByMatch } from "../model/search";
import { ProjectTile } from "../project-tile";
import { Highlight } from "./highlight";

type ChatResultRowProps = {
  chat: ChatDto;
  project: ProjectDto | undefined;
  query: string;
  now: Date;
};

export function ChatResultRow({
  chat,
  project,
  query,
  now,
}: ChatResultRowProps) {
  const t = useTranslations("projects.redesign");
  const date = formatLongRelativeDate(
    chat.lastMessageAt ?? chat.createdAt,
    now,
    t
  );

  return (
    <li className="md:border-rule md:border-b md:last:border-b-0">
      <Link
        className="focus-visible:-outline-offset-2 flex min-h-16 items-center gap-3.5 px-4 py-2 transition-colors hover:bg-paper-2"
        href={`/chat/${chat.id}`}
      >
        <ProjectTile
          projectId={chat.projectId ?? chat.id}
          size="dot"
          swatch={project?.swatch}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-base text-ink leading-snug">
            <Highlight segments={splitByMatch(chat.title, query)} />
          </span>
          <span className="truncate text-[13px] text-ink-3">
            {project ? `${project.name} · ${date}` : date}
          </span>
        </span>
      </Link>
    </li>
  );
}
