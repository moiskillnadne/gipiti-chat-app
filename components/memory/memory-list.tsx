"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ProjectTile } from "@/components/projects/project-tile";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { AccountMemoryIcon } from "./memory-icon";
import type { MemoryRow } from "./model/list-rows";
import { getMemoryHref, type MemorySelection } from "./model/scope";

type RowProps = {
  href: string;
  icon: ReactNode;
  name: string;
  note: ReactNode;
  isCurrent: boolean;
  /** Bare `/memory` shows the account memory beside the list on a desktop. */
  isDesktopCurrent: boolean;
  className?: string;
};

function Row({
  href,
  icon,
  name,
  note,
  isCurrent,
  isDesktopCurrent,
  className,
}: RowProps) {
  return (
    <Link
      aria-current={isCurrent ? "page" : undefined}
      className={cn(
        "flex min-h-[68px] items-center gap-3.5 px-4 py-2.5 text-ink md:min-h-[58px] md:gap-3 md:rounded-[14px] md:border md:border-transparent md:px-3 md:py-2",
        isDesktopCurrent ? "md:border-rule md:bg-card" : "md:hover:bg-paper-2",
        className
      )}
      href={href}
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col gap-1 md:gap-[3px]">
        <span className="truncate text-base leading-[1.3] md:text-[15px]">
          {name}
        </span>
        <span className="text-[13px] text-ink-3 leading-[1.35]">{note}</span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-[18px] shrink-0 text-ink-3 md:hidden"
        strokeWidth={1.6}
      />
    </Link>
  );
}

type MemoryListProps = {
  account: { isEnabled: boolean; factCount: number };
  rows: MemoryRow[];
  selection: MemorySelection;
  className?: string;
};

export function MemoryList({
  account,
  rows,
  selection,
  className,
}: MemoryListProps) {
  const t = useTranslations("memory");
  const describe = (factCount: number, isEnabled: boolean): string => {
    const facts =
      factCount > 0 ? t("factCount", { count: factCount }) : t("empty");

    return isEnabled ? facts : t("offNote", { facts });
  };
  const accountNote = describe(account.factCount, account.isEnabled);
  const isAccount = selection.projectId === null;

  return (
    <nav
      aria-label={t("listLabel")}
      className={cn("flex min-w-0 flex-col gap-6 md:gap-1", className)}
    >
      <Row
        className="max-md:mx-4 max-md:rounded-[16px] max-md:border max-md:border-rule max-md:bg-card"
        href={getMemoryHref(null)}
        icon={
          <AccountMemoryIcon className="md:size-[38px] md:rounded-[10px]" />
        }
        isCurrent={isAccount && selection.isChosen}
        isDesktopCurrent={isAccount}
        name={t("account")}
        note={
          account.factCount > 0 && account.isEnabled ? (
            <>
              <span className="md:hidden">
                {t("accountCount", { facts: accountNote })}
              </span>
              <span className="max-md:hidden">{accountNote}</span>
            </>
          ) : (
            accountNote
          )
        }
      />
      {rows.length > 0 ? (
        <section className="flex flex-col md:gap-1">
          <h2 className="px-4 pb-1 font-medium font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] md:px-3 md:pt-3.5">
            {t("projectsHeading")}
          </h2>
          {rows.map(({ project, factCount, isEnabled }) => (
            <Row
              href={getMemoryHref(project.id)}
              icon={
                <ProjectTile
                  className="md:size-[38px] md:rounded-[10px] md:text-base"
                  name={project.name}
                  projectId={project.id}
                  size="md"
                  swatch={project.swatch}
                />
              }
              isCurrent={selection.projectId === project.id}
              isDesktopCurrent={selection.projectId === project.id}
              key={project.id}
              name={project.name}
              note={describe(factCount, isEnabled)}
            />
          ))}
        </section>
      ) : null}
    </nav>
  );
}
