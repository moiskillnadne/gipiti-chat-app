"use client";

import { Archive, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { FILLED_TEMPLATES, type FilledTemplate } from "../model/templates";
import { ProjectTile } from "../project-tile";
import { PageChrome } from "./page-chrome";
import { SectionHeading } from "./section-heading";
import { ARCHIVE_HREF, SortMenu } from "./sort-menu";

type EmptyStateProps = {
  onCreate: (returnFocusTo: HTMLElement, template?: FilledTemplate) => void;
  /** With projects in the archive the way there stays on screen. */
  archivedCount: number;
};

/** Three example tiles, the middle one in front. */
function TileFan() {
  return (
    <div aria-hidden="true" className="relative h-[132px] w-64 shrink-0">
      <ProjectTile
        className="-rotate-9 absolute top-[34px] left-0"
        letter="Е"
        projectId="empty-left"
        size="lg"
        swatch="sw6"
      />
      <ProjectTile
        className="absolute top-[34px] right-0 rotate-9"
        letter="Р"
        projectId="empty-right"
        size="lg"
        swatch="sw4"
      />
      <ProjectTile
        className="absolute top-2 left-[76px] shadow-[0_0_0_5px_var(--paper)]"
        letter="К"
        projectId="empty-middle"
        size="xl"
        swatch="sw1"
      />
    </div>
  );
}

export function EmptyState({ onCreate, archivedCount }: EmptyStateProps) {
  const t = useTranslations("projects.redesign");
  const createButton = (className: string) => (
    <Button
      className={className}
      onClick={(event) => onCreate(event.currentTarget)}
    >
      <Plus aria-hidden="true" />
      {t("createProject")}
    </Button>
  );

  return (
    <PageChrome
      action={
        archivedCount > 0 ? (
          <Button asChild className="h-11 rounded-[14px]!" variant="outline">
            <Link href={ARCHIVE_HREF}>
              <Archive aria-hidden="true" />
              {t("archive")}
            </Link>
          </Button>
        ) : undefined
      }
      footer={createButton("h-[52px] w-full rounded-[14px]! text-[15px]")}
      isDesktopTitleHidden={archivedCount === 0}
      menu={
        archivedCount > 0 ? (
          <SortMenu
            archivedCount={archivedCount}
            isCompact
            onSortOrderChange={() => {
              // Nothing to order: the list is empty.
            }}
            sortOrder="activity"
          />
        ) : undefined
      }
      title={t("title")}
    >
      <div className="flex flex-1 flex-col justify-center gap-8 px-4 md:flex-row md:flex-wrap md:content-center md:items-center md:gap-x-[88px] md:gap-y-12 md:px-0">
        <div className="flex flex-col items-center gap-3.5 text-center md:flex-[0_1_400px] md:items-start md:gap-[18px] md:text-left">
          <TileFan />
          <h2 className="mt-3.5 font-light text-[26px] text-ink leading-tight tracking-[-0.02em] md:text-[40px] md:leading-[1.1]">
            {t("emptyTitle")}
          </h2>
          <p className="max-w-[310px] text-[15px] text-ink-2 leading-normal md:max-w-none md:text-base">
            {t("emptyText")}
          </p>
          {createButton("mt-2 h-12 rounded-[14px]! text-[15px] max-md:hidden")}
        </div>
        <section className="md:flex-[0_1_420px]">
          <SectionHeading className="px-0" title={t("startFromTemplate")} />
          <ul className="overflow-hidden rounded-[16px] border border-rule bg-card">
            {FILLED_TEMPLATES.map((template) => (
              <li
                className="border-rule border-b last:border-b-0"
                key={template.id}
              >
                <button
                  className="focus-visible:-outline-offset-2 flex min-h-[68px] w-full items-center gap-3.5 px-3.5 py-2.5 text-left text-ink transition-colors hover:bg-paper-2"
                  onClick={(event) =>
                    onCreate(event.currentTarget, template.id)
                  }
                  type="button"
                >
                  <ProjectTile
                    name={t(`templates.${template.id}.name`)}
                    projectId={template.id}
                    size="sm"
                    swatch={template.swatch}
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-medium text-[15px]">
                      {t(`templates.${template.id}.name`)}
                    </span>
                    <span className="text-[13px] text-ink-3 leading-snug">
                      {t(`templates.${template.id}.preview`)}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-ink-3"
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </PageChrome>
  );
}
