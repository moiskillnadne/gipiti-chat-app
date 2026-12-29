"use client";

import {
  SECTION_TITLE_ID,
  SectionHeader,
} from "@/app/account/_components/section-header";
import { getApiErrorCode } from "@/client/shared/api/errors";
import { useMemoryData } from "@/components/memory/hooks/use-memory-data";
import { MemoryPanel } from "@/components/memory/memory-panel";
import {
  buildMemoryList,
  hasOwnMemory,
} from "@/components/memory/model/list-rows";
import { MEMORY_PROJECTS_HREF } from "@/components/memory/model/scope";
import { UndoToast } from "@/components/memory/undo-toast";
import { LoadError } from "@/components/projects/list/load-states";
import { useTranslations } from "@/lib/i18n/translate";

import type { MemoryPageData } from "../_lib/load-memory-page-data";
import { useMemoryColumnRefresh } from "./use-memory-column-refresh";
import { useSendOnLeave } from "./use-send-on-leave";

type MemoryViewProps = {
  /** Null for the account memory. */
  projectId: string | null;
  initial: MemoryPageData;
  /** The server's clock, so that both renders date the facts alike. */
  now: string;
};

export function MemoryView({ projectId, initial, now }: MemoryViewProps) {
  const t = useTranslations("memory");
  const data = useMemoryData(projectId, initial);
  const refreshColumn = useMemoryColumnRefresh();
  const memory = data.memory.data ?? initial.memory;
  const projects = data.projects.data ?? initial.projects;
  // An archived project is in no list, so it comes on its own.
  const project =
    projects.find(({ id }) => id === projectId) ?? initial.project;
  const targets =
    project && !projects.some(({ id }) => id === project.id)
      ? [project, ...projects]
      : projects;
  const list = buildMemoryList(
    data.memories.data ?? initial.memories,
    projects,
    { projectId, isEnabled: memory.isEnabled, factCount: data.facts.length }
  );
  // Gone, or switched off for the account. Offline, what is shown stays.
  const isRefused = ["NOT_FOUND", "FORBIDDEN"].includes(
    getApiErrorCode(data.memory.error) ?? ""
  );
  const name = project?.name ?? t("account");
  useSendOnLeave();

  // Size containment: a long name must wrap, not widen the page. The bottom
  // space keeps the undo toast off the last button.
  return (
    <div className="flex min-w-0 flex-col gap-6 pb-16 [contain:inline-size]">
      <SectionHeader
        back={
          projectId
            ? {
                href: MEMORY_PROJECTS_HREF,
                label: t("backToList"),
                parent: t("projectsTitle"),
              }
            : undefined
        }
        isTitleHidden={projectId !== null}
        title={projectId ? name : t("title")}
      />
      {projectId ? null : (
        <p className="px-1 text-[15px] text-ink-3 leading-normal">
          {t("intro")}
        </p>
      )}
      <section
        aria-label={projectId ? undefined : t("account")}
        // A project's name is in the heading; an attribute would reach Webvisor.
        aria-labelledby={projectId ? SECTION_TITLE_ID : undefined}
        className="flex min-w-0 flex-col gap-5 rounded-[16px]"
        data-memory-panel
        tabIndex={-1}
      >
        {isRefused ? (
          <LoadError
            message={t("loadFailed")}
            onRetry={() => data.memory.mutate()}
          />
        ) : null}
        <MemoryPanel
          accountFactCount={list.account.factCount}
          facts={data.facts}
          memory={memory}
          now={new Date(now)}
          onChanged={refreshColumn}
          projectCount={list.rows.filter(hasOwnMemory).length}
          projectId={projectId}
          projects={targets}
        />
      </section>
      <UndoToast />
    </div>
  );
}
