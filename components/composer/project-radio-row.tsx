"use client";

import { Check } from "lucide-react";

import type { ProjectDto } from "@/client/shared/api/types";
import { SheetRow } from "@/components/ui/bottom-sheet/sheet-card";
import { MenuRow } from "./menu-row";
import { ProjectSwatch } from "./project-swatch";

type ProjectRadioRowProps = {
  project: ProjectDto;
  isPhone: boolean;
  isChecked: boolean;
  isTabStop: boolean;
  onPick: () => void;
};

export function ProjectRadioRow({
  project,
  isPhone,
  isChecked,
  isTabStop,
  onPick,
}: ProjectRadioRowProps) {
  if (isPhone) {
    return (
      <SheetRow
        hint={project.description ?? undefined}
        icon={<ProjectSwatch project={project} />}
        isChecked={isChecked}
        isTabStop={isTabStop}
        label={project.name}
        onClick={onPick}
      />
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: the whole row is the radio
    <MenuRow
      aria-checked={isChecked}
      className={isChecked ? "bg-citrus-soft/55" : undefined}
      hint={project.description ?? undefined}
      icon={<ProjectSwatch project={project} />}
      label={project.name}
      onClick={onPick}
      role="radio"
      tabIndex={isTabStop ? 0 : -1}
      trailing={
        <Check
          aria-hidden="true"
          className={isChecked ? "text-citrus-ink" : "opacity-0"}
          size={15}
          strokeWidth={2.2}
        />
      }
    />
  );
}
