"use client";

import { X } from "lucide-react";

import type { MemoryFactDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { describeFactSource } from "./model/fact-source";

type FactRowProps = {
  fact: MemoryFactDto;
  now: Date;
  onEdit: (button: HTMLElement) => void;
  /** `isByKeyboard`: the focus then goes to "undo". */
  onForget: (isByKeyboard: boolean) => void;
};

export function FactRow({ fact, now, onEdit, onForget }: FactRowProps) {
  const t = useTranslations("memory");

  return (
    // ym-hide-content: Webvisor must not record the fact
    <div className="ym-hide-content flex items-center gap-1 pr-1.5">
      <button
        className="-outline-offset-2 flex min-h-[60px] min-w-0 flex-1 flex-col justify-center gap-1 rounded-[8px] py-2.5 pl-4 text-left"
        data-fact-edit={fact.id}
        onClick={(event) => onEdit(event.currentTarget)}
        type="button"
      >
        <span className="text-[15px] text-ink leading-[1.4] [overflow-wrap:anywhere]">
          {fact.text}
        </span>
        <span className="text-[13px] text-ink-3 leading-[1.35] [overflow-wrap:anywhere]">
          {describeFactSource(fact, now, t)}
        </span>
      </button>
      <button
        className="relative flex size-11 shrink-0 items-center justify-center rounded-[12px] text-ink-3 hover:bg-paper-2 hover:text-ink"
        data-fact-forget={fact.id}
        onClick={(event) => onForget(event.detail === 0)}
        type="button"
      >
        <X aria-hidden="true" className="size-4" strokeWidth={1.6} />
        <span className="sr-only">{t("forgetNamed", { text: fact.text })}</span>
      </button>
    </div>
  );
}
