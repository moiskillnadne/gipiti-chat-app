"use client";

import { useEffect } from "react";

import { getApiErrorCode } from "@/client/shared/api/errors";
import type {
  MemoriesDto,
  MemoryDto,
  ProjectDto,
} from "@/client/shared/api/types";
import { LoadError } from "@/components/projects/list/load-states";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { useSidebar } from "@/components/ui/sidebar";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { undoToast } from "./hooks/memory-stores";
import { useMemoryData } from "./hooks/use-memory-data";
import { MemoryHeader } from "./memory-header";
import { MemoryList } from "./memory-list";
import { MemoryPanel } from "./memory-panel";
import { buildMemoryList } from "./model/list-rows";
import type { MemorySelection } from "./model/scope";
import { UndoToast } from "./undo-toast";

type MemoryScreenProps = {
  selection: MemorySelection;
  initial: {
    memories: MemoriesDto;
    projects: ProjectDto[];
    memory: MemoryDto;
    project: ProjectDto | null;
  };
  /** The server's clock, so that both renders date the facts alike. */
  now: string;
};

/** A forget that still waits for its undo leaves with the screen. */
const useSendOnLeave = ({ projectId, isChosen }: MemorySelection): void => {
  // biome-ignore lint/correctness/useExhaustiveDependencies: another memory on the same screen is leaving too
  useEffect(
    () => () => {
      undoToast.commit();
    },
    [projectId, isChosen]
  );
  useEffect(() => {
    const send = (): void => {
      undoToast.commit();
    };
    // A hidden tab may be closed with no further event: the undo is given up.
    const sendWhenHidden = (): void => {
      if (document.visibilityState === "hidden") {
        send();
      }
    };
    window.addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", sendWhenHidden);

    return () => {
      window.removeEventListener("pagehide", send);
      document.removeEventListener("visibilitychange", sendWhenHidden);
    };
  }, []);
};

export function MemoryScreen({ selection, initial, now }: MemoryScreenProps) {
  const t = useTranslations("memory");
  const { open } = useSidebar();
  const { projectId, isChosen } = selection;
  const data = useMemoryData(projectId, initial);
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
  useSendOnLeave(selection);

  // Size containment: a long name must truncate, not widen the page.
  return (
    <div className="relative flex h-dvh min-w-0 flex-col [contain:inline-size]">
      <MemoryHeader title={isChosen ? name : null} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col gap-6 md:gap-8 md:px-8 md:pt-11 md:pb-10">
          <div
            className={cn(
              "flex flex-col gap-2 px-4 pt-2 md:px-0 md:pt-0",
              isChosen && "max-md:hidden"
            )}
          >
            {open ? null : <SidebarToggle className="size-10 max-md:hidden" />}
            <h1
              className="font-light text-[30px] text-ink leading-[1.15] tracking-[-0.02em] md:text-[34px]"
              data-memory-heading
              tabIndex={-1}
            >
              {t("title")}
            </h1>
            <p className="text-[15px] text-ink-3 leading-normal">
              {t("intro")}
            </p>
          </div>
          <div className="flex flex-1 flex-col md:flex-row md:flex-wrap md:items-start md:gap-x-12 md:gap-y-8">
            <MemoryList
              account={list.account}
              className={cn("md:flex-[1_1_260px]", isChosen && "max-md:hidden")}
              rows={list.rows}
              selection={selection}
            />
            <section
              aria-label={name}
              className={cn(
                "flex min-w-0 flex-col gap-5 px-4 pt-2 md:flex-[2_1_420px] md:px-0 md:pt-0",
                isChosen ? "max-md:flex-1" : "max-md:hidden"
              )}
              data-memory-panel
              tabIndex={-1}
            >
              <h2 className="font-normal text-[22px] text-ink leading-tight tracking-[-0.01em] [overflow-wrap:anywhere] max-md:hidden">
                {name}
              </h2>
              {isRefused ? (
                <LoadError
                  message={t("loadFailed")}
                  onRetry={() => data.memory.mutate()}
                />
              ) : null}
              <MemoryPanel
                accountFactCount={list.account.factCount}
                facts={data.facts}
                key={projectId ?? "account"}
                memory={memory}
                now={new Date(now)}
                projectId={projectId}
                projects={targets}
              />
            </section>
          </div>
        </div>
      </div>
      <UndoToast />
    </div>
  );
}
