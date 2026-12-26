"use client";

import type { ReactNode } from "react";

import type { MemoryFactDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { FactRow } from "./fact-row";

type FactListProps = {
  facts: MemoryFactDto[];
  /** How many the memory holds: an editor may outlive its fact. */
  count: number;
  now: Date;
  /** The card that takes a row's place, or null to keep the row. */
  renderEditor: (fact: MemoryFactDto) => ReactNode;
  onEdit: (factId: string, button: HTMLElement) => void;
  onForget: (factId: string, isByKeyboard: boolean) => void;
  onClear: (button: HTMLElement) => void;
};

/** What is remembered, with how it gets there and the way to clear it. */
export function FactList({
  facts,
  count,
  now,
  renderEditor,
  onEdit,
  onForget,
  onClear,
}: FactListProps) {
  const t = useTranslations("memory");

  return (
    <>
      <section className="flex flex-col gap-0.5">
        <h2 className="flex items-baseline gap-2 pb-0.5 font-medium font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
          {t("listHeading")}
          <span className="tracking-normal">{count}</span>
        </h2>
        <ul className="divide-y divide-rule">
          {facts.map((fact) => (
            <li key={fact.id}>
              {renderEditor(fact) ?? (
                <FactRow
                  fact={fact}
                  now={now}
                  onEdit={(button) => onEdit(fact.id, button)}
                  onForget={(isByKeyboard) => onForget(fact.id, isByKeyboard)}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
      <div className="flex flex-col items-start gap-2.5">
        <p className="text-[13px] text-ink-3 leading-normal">{t("hint")}</p>
        <button
          className="-ml-4 h-11 rounded-[12px] px-4 font-medium text-[15px] text-danger-ink hover:bg-danger-soft"
          onClick={(event) => onClear(event.currentTarget)}
          type="button"
        >
          {t("clear")}
        </button>
      </div>
    </>
  );
}
