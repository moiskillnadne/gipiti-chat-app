"use client";

import { useSyncExternalStore } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { undoToast } from "./hooks/memory-stores";

/**
 * The screen's own toast, centred over the content pane: from `lg` the
 * account's 360px column is beside it. It waits
 * while it is pointed at or focused.
 */
export function UndoToast() {
  const t = useTranslations("memory");
  const entry = useSyncExternalStore(
    undoToast.subscribe,
    undoToast.getSnapshot,
    () => null
  );

  return (
    // The region is always there, so that a new message is announced.
    <output
      aria-live="polite"
      className="md:-translate-x-1/2 pointer-events-none fixed right-3 bottom-[max(22px,env(safe-area-inset-bottom))] left-3 z-20 block md:right-auto md:bottom-7 md:left-1/2 md:w-[360px] md:max-w-[calc(100%-2rem)] lg:left-[calc(50%+180px)]"
    >
      {entry ? (
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: hovering only holds the countdown
        // biome-ignore lint/a11y/noStaticElementInteractions: the same
        <div
          className="pointer-events-auto flex min-h-12 items-center gap-3 rounded-[14px] bg-ink py-1 pr-1.5 pl-4 text-[15px] text-white"
          onBlur={() => undoToast.release("focus")}
          onFocus={() => undoToast.hold("focus")}
          onPointerEnter={() => undoToast.hold("hover")}
          onPointerLeave={() => undoToast.release("hover")}
        >
          <span className="min-w-0 flex-1">{entry.message}</span>
          <button
            className="h-11 rounded-[10px] px-3 font-medium text-citrus focus-visible:outline-2 focus-visible:outline-citrus"
            data-memory-undo
            onClick={undoToast.undo}
            type="button"
          >
            {t("undo")}
          </button>
        </div>
      ) : null}
    </output>
  );
}
