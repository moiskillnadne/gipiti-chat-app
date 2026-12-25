"use client";

import { Plus } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

import { INSTRUCTION_CHIPS } from "./model/instructions";

/** Ready lines to start the instructions from. */
export function InstructionChips({ onAdd }: { onAdd: (line: string) => void }) {
  const t = useTranslations("projects.home");

  return (
    <fieldset>
      <legend className="mb-2 text-[13px] text-ink-3">
        {t("chipsHeading")}
      </legend>
      <div className="flex flex-wrap gap-2">
        {INSTRUCTION_CHIPS.map((chip) => (
          <button
            className="flex min-h-10 items-center gap-1.5 rounded-full border border-rule bg-card px-3.5 font-medium text-ink text-sm hover:bg-paper-2 [@media(pointer:coarse)]:min-h-11"
            key={chip}
            onClick={() => onAdd(t(`chips.${chip}.line`))}
            type="button"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            {t(`chips.${chip}.label`)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
