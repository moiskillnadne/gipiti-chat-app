"use client";

import type { ProjectDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { useChatSearch } from "../hooks/use-chat-search";
import { LoadError } from "../list/load-states";
import { ProjectList } from "../list/project-list";
import { ProjectRow } from "../list/project-row";
import { filterProjectsByName, splitByMatch } from "../model/search";
import { ChatResultRow } from "./chat-result-row";

type SearchResultsProps = {
  query: string;
  projects: ProjectDto[];
  /** Archived ones too: their chats are found, and need a name and a colour. */
  archivedProjects: ProjectDto[];
};

/** Projects filtered here in the browser, chats found by the server. */
export function SearchResults({
  query,
  projects,
  archivedProjects,
}: SearchResultsProps) {
  const t = useTranslations("projects.redesign");
  const tErrors = useTranslations("errors");
  const { chats, hasMore, isLoading, hasError, retry } = useChatSearch(query);

  if (!query.trim()) {
    return (
      <p className="px-4 text-ink-3 text-sm md:px-0">
        {t("searchNothingHint")}
      </p>
    );
  }

  const now = new Date();
  const found = filterProjectsByName(projects, query);
  const projectsById = new Map(
    [...projects, ...archivedProjects].map((project) => [project.id, project])
  );
  const chatCount = hasMore ? `${chats.length}+` : chats.length;
  const isEmpty =
    !(isLoading || hasError) && found.length === 0 && chats.length === 0;

  return (
    <>
      <output aria-live="polite" className="sr-only">
        {isLoading
          ? t("searching")
          : t("searchResults", {
              projects: found.length,
              chats: chatCount,
            })}
      </output>
      {found.length > 0 ? (
        <ProjectList count={found.length} title={t("searchProjects")}>
          {found.map((project) => (
            <ProjectRow
              key={project.id}
              nameSegments={splitByMatch(project.name, query)}
              now={now}
              project={project}
            />
          ))}
        </ProjectList>
      ) : null}
      {chats.length > 0 ? (
        <ProjectList count={chatCount} title={t("searchChats")}>
          {chats.map((chat) => (
            <ChatResultRow
              chat={chat}
              key={chat.id}
              now={now}
              project={projectsById.get(chat.projectId ?? "")}
              query={query}
            />
          ))}
        </ProjectList>
      ) : null}
      {hasMore ? (
        <p className="px-4 text-[13px] text-ink-3 md:px-0">
          {t("searchMore", { count: chats.length })}
        </p>
      ) : null}
      {isLoading ? (
        <p aria-hidden="true" className="px-4 text-ink-3 text-sm md:px-0">
          {t("searching")}
        </p>
      ) : null}
      {hasError ? (
        <LoadError
          message={tErrors("api.projectSearchFailed")}
          onRetry={retry}
        />
      ) : null}
      {isEmpty ? (
        <div className="px-4 py-6 text-center">
          <p className="font-medium text-ink text-sm">{t("searchNothing")}</p>
          <p className="mt-1 text-[13px] text-ink-3">
            {t("searchNothingHint")}
          </p>
        </div>
      ) : null}
    </>
  );
}
