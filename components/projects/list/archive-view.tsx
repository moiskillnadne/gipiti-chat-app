"use client";

import type { ProjectDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { sortProjects } from "../model/list";
import { ListSkeleton, LoadError } from "./load-states";
import { PageChrome } from "./page-chrome";
import { ProjectList } from "./project-list";
import { ProjectRow } from "./project-row";
import { ArchivedRowActions, type RowHandlers } from "./row-actions";

type ArchiveViewProps = {
  projects: ProjectDto[] | undefined;
  hasError: boolean;
  onRetry: () => void;
  handlers: RowHandlers;
};

export function ArchiveView({
  projects,
  hasError,
  onRetry,
  handlers,
}: ArchiveViewProps) {
  const t = useTranslations("projects.redesign");
  const tErrors = useTranslations("errors");
  const now = new Date();

  const renderBody = () => {
    if (!projects) {
      return hasError ? (
        <LoadError
          message={tErrors("api.projectsLoadFailed")}
          onRetry={onRetry}
        />
      ) : (
        <ListSkeleton />
      );
    }
    if (projects.length === 0) {
      return (
        <div className="px-4 py-10 text-center">
          <p className="font-medium text-ink text-sm">{t("archiveEmpty")}</p>
          <p className="mt-1 text-[13px] text-ink-3">{t("archiveEmptyHint")}</p>
        </div>
      );
    }

    return (
      <ProjectList>
        {sortProjects(projects, "activity").map((project) => (
          <ProjectRow
            actions={
              <ArchivedRowActions handlers={handlers} project={project} />
            }
            key={project.id}
            now={now}
            project={project}
          />
        ))}
      </ProjectList>
    );
  };

  return (
    <PageChrome backHref="/projects" title={t("archive")}>
      {renderBody()}
    </PageChrome>
  );
}
