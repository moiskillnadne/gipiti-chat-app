"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { SectionHeader } from "@/app/account/_components/section-header";
import { SettingsGroup } from "@/app/account/_components/settings-group";
import { useMemoryData } from "@/components/memory/hooks/use-memory-data";
import {
  buildMemoryList,
  hasOwnMemory,
} from "@/components/memory/model/list-rows";
import { getMemoryHref } from "@/components/memory/model/scope";
import { ProjectTile } from "@/components/projects/project-tile";
import { useTranslations } from "@/lib/i18n/translate";

import type { MemoryPageData } from "../_lib/load-memory-page-data";

/** The projects that have a memory of their own. */
export function ProjectListView({ initial }: { initial: MemoryPageData }) {
  const t = useTranslations("memory");
  const data = useMemoryData(null, initial);
  const rows = buildMemoryList(
    data.memories.data ?? initial.memories,
    data.projects.data ?? initial.projects,
    null
  ).rows.filter(hasOwnMemory);
  const describe = (factCount: number, isEnabled: boolean): string => {
    const facts =
      factCount > 0 ? t("factCount", { count: factCount }) : t("empty");

    return isEnabled ? facts : t("offNote", { facts });
  };

  return (
    <div className="flex min-w-0 flex-col gap-6 [contain:inline-size]">
      <SectionHeader
        back={{
          href: getMemoryHref(null),
          label: t("backToMemory"),
          parent: t("title"),
        }}
        title={t("projectsTitle")}
      />
      {rows.length === 0 ? (
        <p className="px-1 text-[15px] text-ink-3 leading-normal">
          {t("noProjects")}
        </p>
      ) : (
        <SettingsGroup>
          {rows.map(({ project, factCount, isEnabled }) => (
            <li className="group/row" key={project.id}>
              <Link
                className="-outline-offset-2 flex items-center gap-3.5 pl-4 hover:bg-paper-2 motion-safe:transition-colors"
                href={getMemoryHref(project.id)}
              >
                <ProjectTile
                  name={project.name}
                  projectId={project.id}
                  size="sm"
                  swatch={project.swatch}
                />
                <span className="flex min-h-[64px] min-w-0 flex-1 items-center gap-2.5 border-rule border-b py-2.5 pr-4 group-last/row:border-b-0">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="ym-hide-content text-base leading-[1.3] [overflow-wrap:anywhere]">
                      {project.name}
                    </span>
                    <span className="text-[13px] text-ink-3 leading-[1.4]">
                      {describe(factCount, isEnabled)}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-[18px] shrink-0 text-ink-3"
                  />
                </span>
              </Link>
            </li>
          ))}
        </SettingsGroup>
      )}
    </div>
  );
}
