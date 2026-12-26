"use client";

import { ChevronLeft, Menu } from "lucide-react";
import Link from "next/link";

import { SQUARE_BUTTON_CLASS } from "@/components/projects/list/page-chrome";
import { useSidebar } from "@/components/ui/sidebar";
import { useTranslations } from "@/lib/i18n/translate";

/** The phone's top bar: the menu over the list, the way back over a memory. */
export function MemoryHeader({ title }: { title: string | null }) {
  const t = useTranslations("memory");
  const { toggleSidebar } = useSidebar();

  if (title === null) {
    return (
      <header className="flex items-center px-4 py-3 md:hidden">
        <button
          aria-label={t("openSidebar")}
          className={SQUARE_BUTTON_CLASS}
          onClick={toggleSidebar}
          type="button"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </header>
    );
  }

  return (
    <header className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-4 py-3 md:hidden">
      <Link
        aria-label={t("backToList")}
        className={SQUARE_BUTTON_CLASS}
        href="/memory"
      >
        <ChevronLeft aria-hidden="true" className="size-5" />
      </Link>
      <h1 className="truncate text-center font-medium text-[17px] text-ink">
        {title}
      </h1>
    </header>
  );
}
