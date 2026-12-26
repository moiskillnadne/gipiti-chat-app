"use client";

import type { ProjectFileDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { getCapacityPercent } from "./model/file-text";

export function CapacityBar({ files }: { files: ProjectFileDto[] }) {
  const t = useTranslations("projects.home");
  const percent = getCapacityPercent(files);
  const label = t("filled", { percent });

  return (
    <div className="flex flex-col gap-1.5">
      <progress
        aria-label={label}
        className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-paper-3 [&::-moz-progress-bar]:bg-citrus [&::-webkit-progress-bar]:bg-paper-3 [&::-webkit-progress-value]:bg-citrus"
        max={100}
        value={percent}
      />
      <span className="text-[13px] text-ink-3">{label}</span>
    </div>
  );
}
