"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import type { KeyRowData } from "../_lib/build-key-row";
import { KeyRows } from "./key-rows";

/** Revoked and expired keys, folded into one row until asked for. */
export function InactiveKeys({
  rows,
  onOpen,
}: {
  rows: KeyRowData[];
  onOpen: (keyId: string, opener: HTMLElement) => void;
}) {
  const t = useTranslations("account.apiKeys");
  const [isOpen, setIsOpen] = useState(false);
  const listId = useId();

  return (
    <section className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-[16px] border border-rule bg-card">
        <button
          aria-controls={listId}
          aria-expanded={isOpen}
          className="-outline-offset-2 flex min-h-14 w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-left hover:bg-paper-2 motion-safe:transition-colors"
          onClick={() => setIsOpen((wasOpen) => !wasOpen)}
          type="button"
        >
          <span className="min-w-0 flex-1 text-base">{t("inactiveTitle")}</span>
          <span className="text-[15px] text-ink-3 tabular-nums">
            {rows.length}
          </span>
          <ChevronRight
            aria-hidden
            className={cn(
              "size-[18px] shrink-0 text-ink-3 motion-safe:transition-transform",
              isOpen && "rotate-90"
            )}
          />
        </button>
      </div>
      <div hidden={!isOpen} id={listId}>
        <KeyRows onOpen={onOpen} rows={rows} />
      </div>
    </section>
  );
}
