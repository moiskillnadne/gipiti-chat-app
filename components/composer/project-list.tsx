"use client";

import {
  FolderOpen,
  type LucideIcon,
  Plus,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SheetCard, SheetRow } from "@/components/ui/bottom-sheet/sheet-card";
import { useProject } from "@/contexts/project-context";
import { useIsProjectsRedesign } from "@/contexts/projects-redesign-context";
import { useTranslations } from "@/lib/i18n/translate";
import { MenuRow } from "./menu-row";
import { ProjectRadioRow } from "./project-radio-row";

/** A longer list gets a search field. */
const SEARCH_FROM_COUNT = 8;

type ProjectAction = {
  label: string;
  Icon: LucideIcon;
  iconSize?: number;
  strokeWidth?: number;
  run: () => void;
};

type ProjectListProps = {
  isPhone: boolean;
  /** A project (or none) was picked, or the list leads away. */
  onDone: () => void;
  /** Told whether a search is typed in: the menu then stops animating. */
  onSearchingChange?: (isSearching: boolean) => void;
};

/** The projects to put the chat into, shared by «+» and the header's chip. */
export function ProjectList({
  isPhone,
  onDone,
  onSearchingChange,
}: ProjectListProps) {
  const tInput = useTranslations("chat.input");
  const tMenu = useTranslations("chat.input.addMenu");
  const router = useRouter();
  const { currentProjectId, setProjectId, projects, isLoading } = useProject();
  const isProjectsRedesign = useIsProjectsRedesign();
  const [query, setQuery] = useState("");

  const needle = query.trim().toLowerCase();
  const shownProjects = needle
    ? projects.filter((project) => project.name.toLowerCase().includes(needle))
    : projects;
  const getEmptyText = (): string => {
    if (isLoading) {
      return tInput("projectsLoading");
    }
    return tInput(needle ? "projectsNotFound" : "noProjectsShort");
  };
  const tabStopId = shownProjects.some(
    (project) => project.id === currentProjectId
  )
    ? currentProjectId
    : shownProjects.at(0)?.id;

  const pick = (projectId: string | null): void => {
    setProjectId(projectId);
    onDone();
  };
  const open = (href: string): void => {
    onDone();
    router.push(href);
  };

  const actions: ProjectAction[] = [
    ...(isProjectsRedesign && currentProjectId
      ? [
          {
            label: tMenu("openProject"),
            Icon: FolderOpen,
            run: () => open(`/projects/${currentProjectId}`),
          },
        ]
      : []),
    ...(currentProjectId
      ? [{ label: tMenu("withoutProject"), Icon: X, run: () => pick(null) }]
      : []),
    {
      label: tInput("newProject"),
      Icon: Plus,
      // The glyph of the «+» button: at 19 px an iPhone breaks its bar.
      iconSize: 20,
      strokeWidth: 1.8,
      run: () => open("/projects?create=1"),
    },
    {
      label: tInput("manageProjects"),
      Icon: Settings2,
      run: () => open("/projects"),
    },
  ];

  return (
    <div className="flex min-h-0 flex-col gap-2 max-md:gap-2.5">
      {projects.length >= SEARCH_FROM_COUNT ? (
        <label className="flex h-9 flex-none items-center gap-2 rounded-full bg-paper-2 px-3 text-ink-3 max-md:h-11 max-md:bg-white">
          <Search aria-hidden="true" size={15} strokeWidth={1.7} />
          <input
            aria-label={tInput("searchProjects")}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none max-md:text-base"
            onChange={(event) => {
              setQuery(event.target.value);
              onSearchingChange?.(event.target.value.trim() !== "");
            }}
            placeholder={tInput("searchProjects")}
            value={query}
          />
        </label>
      ) : null}

      {shownProjects.length === 0 ? (
        <p className="px-2.5 py-2 text-[13px] text-ink-3">{getEmptyText()}</p>
      ) : (
        <SheetCard
          aria-label={tMenu("project")}
          className="max-h-[min(264px,40dvh)] overflow-y-auto max-md:max-h-[46dvh] md:rounded-none md:bg-transparent md:[&>*+*]:before:hidden"
          role="radiogroup"
        >
          {shownProjects.map((project) => (
            <ProjectRadioRow
              isChecked={project.id === currentProjectId}
              isPhone={isPhone}
              isTabStop={project.id === tabStopId}
              key={project.id}
              onPick={() => pick(project.id)}
              project={project}
            />
          ))}
        </SheetCard>
      )}

      {isPhone ? (
        <SheetCard>
          {actions.map(({ label, Icon, iconSize, strokeWidth, run }) => (
            <SheetRow
              icon={
                <Icon size={iconSize ?? 19} strokeWidth={strokeWidth ?? 1.7} />
              }
              key={label}
              label={label}
              onClick={run}
              trailing={<span />}
            />
          ))}
        </SheetCard>
      ) : (
        <div className="border-rule border-t pt-1">
          {actions.map(({ label, Icon, iconSize, strokeWidth, run }) => (
            <MenuRow
              icon={
                <Icon
                  size={iconSize ? 18 : 16}
                  strokeWidth={strokeWidth ?? 1.7}
                />
              }
              key={label}
              label={label}
              onClick={run}
            />
          ))}
        </div>
      )}
    </div>
  );
}
