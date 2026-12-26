"use client";

import { useId } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import type { SpendingFilterValue } from "../_lib/build-day-groups";

const OPTIONS: readonly SpendingFilterValue[] = ["all", "chat", "api"];

/** «Все / Чаты / API» as radio buttons (arrow keys move between them). */
export function SourceFilter({
  label,
  value,
  onChange,
}: {
  /** The accessible name of the group. */
  label: string;
  value: SpendingFilterValue;
  onChange: (value: SpendingFilterValue) => void;
}) {
  const t = useTranslations("account.spending.filter");
  const groupName = useId();

  return (
    <fieldset className="min-w-0 lg:w-[280px]">
      <legend className="sr-only">{label}</legend>
      <div className="flex gap-0.5 rounded-[12px] bg-paper-2 p-[3px]">
        {OPTIONS.map((option) => (
          <label
            className={cn(
              "flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[10px] text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink",
              option === value ? "bg-card shadow-sm" : "text-ink-2"
            )}
            key={option}
          >
            <input
              checked={option === value}
              className="sr-only"
              name={groupName}
              onChange={() => onChange(option)}
              type="radio"
            />
            <span>{t(option)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
