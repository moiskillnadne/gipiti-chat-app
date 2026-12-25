"use client";

import { Archive, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { ProjectDto } from "@/client/shared/api/types";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

import { type SortOrder, splitIntoSections } from "../model/list";
import { MobileSearchHeader, SearchField } from "../search/search-field";
import { SearchResults } from "../search/search-results";
import { PageChrome } from "./page-chrome";
import { ProjectList } from "./project-list";
import { ProjectRow } from "./project-row";
import { RowActions, type RowHandlers } from "./row-actions";
import { ARCHIVE_HREF, SortMenu } from "./sort-menu";

type ListViewProps = {
  projects: ProjectDto[];
  archivedProjects: ProjectDto[];
  sortOrder: SortOrder;
  onSortOrderChange: (order: SortOrder) => void;
  onCreate: (returnFocusTo: HTMLElement) => void;
  handlers: RowHandlers;
};

export function ListView({
  projects,
  archivedProjects,
  sortOrder,
  onSortOrderChange,
  onCreate,
  handlers,
}: ListViewProps) {
  const t = useTranslations("projects.redesign");
  const [query, setQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const isSearching = isSearchOpen || query.trim() !== "";
  const closeSearch = (): void => {
    setIsSearchOpen(false);
    setQuery("");
  };
  const now = new Date();
  const { pinned, recent } = splitIntoSections(projects, sortOrder);
  const sections = [
    { key: "pinned", title: t("pinnedHeading"), items: pinned },
    { key: "recent", title: t("recentHeading"), items: recent },
  ].filter((section) => section.items.length > 0);

  return (
    <PageChrome
      action={
        <Button
          className="h-11 rounded-[14px]!"
          onClick={(event) => onCreate(event.currentTarget)}
        >
          <Plus aria-hidden="true" />
          {t("newProject")}
        </Button>
      }
      footer={
        isSearching ? undefined : (
          <>
            <button
              className="flex h-[50px] min-w-0 flex-1 items-center gap-2.5 rounded-[14px] border border-rule bg-card px-4 text-base text-ink-3"
              onClick={() => setIsSearchOpen(true)}
              type="button"
            >
              <Search aria-hidden="true" className="size-[18px] shrink-0" />
              {t("search")}
            </button>
            <Button
              className="h-[50px] shrink-0 rounded-[14px]! text-[15px]"
              onClick={(event) => onCreate(event.currentTarget)}
            >
              <Plus aria-hidden="true" />
              {t("newProject")}
            </Button>
          </>
        )
      }
      menu={
        <SortMenu
          archivedCount={archivedProjects.length}
          isCompact
          onSortOrderChange={onSortOrderChange}
          sortOrder={sortOrder}
        />
      }
      mobileHeader={
        isSearching ? (
          <MobileSearchHeader
            onClose={closeSearch}
            onQueryChange={setQuery}
            query={query}
          />
        ) : undefined
      }
      title={t("title")}
    >
      <div className="flex flex-wrap gap-2.5 max-md:hidden">
        <SearchField
          className="h-11 flex-[1_1_140px] rounded-[12px]"
          onClose={closeSearch}
          onQueryChange={setQuery}
          query={query}
        />
        <SortMenu onSortOrderChange={onSortOrderChange} sortOrder={sortOrder} />
        <Button asChild className="h-11 rounded-[14px]!" variant="outline">
          <Link href={ARCHIVE_HREF}>
            <Archive aria-hidden="true" />
            {t("archive")}
          </Link>
        </Button>
      </div>
      {isSearching ? (
        <SearchResults
          archivedProjects={archivedProjects}
          projects={projects}
          query={query}
        />
      ) : (
        sections.map((section) => (
          <ProjectList key={section.key} title={section.title}>
            {section.items.map((project) => (
              <ProjectRow
                actions={<RowActions handlers={handlers} project={project} />}
                key={project.id}
                now={now}
                project={project}
              />
            ))}
          </ProjectList>
        ))
      )}
    </PageChrome>
  );
}
