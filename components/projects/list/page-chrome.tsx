"use client";

import { ArrowLeft, Menu } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { SidebarToggle } from "@/components/sidebar-toggle";
import { useSidebar } from "@/components/ui/sidebar";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

export const SQUARE_BUTTON_CLASS =
  "flex size-11 shrink-0 items-center justify-center rounded-[12px] border border-rule bg-card text-ink";

type PageChromeProps = {
  title: string;
  /** A deeper view has a way back where the list has the sidebar button. */
  backHref?: string;
  /** The button at the right of the phone header. */
  menu?: ReactNode;
  /** The empty screen has its own heading from 768px. */
  isDesktopTitleHidden?: boolean;
  /** The button at the right of the desktop header. */
  action?: ReactNode;
  /** Takes the phone header's place (the search field). */
  mobileHeader?: ReactNode;
  /** Pinned under the content on a phone. */
  footer?: ReactNode;
  children: ReactNode;
};

/** The header, the scrolling body and the phone's bottom bar of the section. */
export function PageChrome({
  title,
  backHref,
  menu,
  action,
  isDesktopTitleHidden = false,
  mobileHeader,
  footer,
  children,
}: PageChromeProps) {
  const t = useTranslations("projects.redesign");
  const { open, toggleSidebar } = useSidebar();
  const back = backHref ? (
    <Link
      aria-label={t("backToProjects")}
      className={SQUARE_BUTTON_CLASS}
      href={backHref}
    >
      <ArrowLeft aria-hidden="true" className="size-5" />
    </Link>
  ) : null;

  // Size containment: a long name must truncate, not widen the page.
  return (
    <div className="flex h-dvh min-w-0 flex-col [contain:inline-size]">
      {mobileHeader ?? (
        <header className="flex items-center gap-2 px-4 py-3 md:hidden">
          {back ?? (
            <button
              aria-label={t("openSidebar")}
              className={SQUARE_BUTTON_CLASS}
              onClick={toggleSidebar}
              type="button"
            >
              <Menu aria-hidden="true" className="size-5" />
            </button>
          )}
          <h1
            className="min-w-0 flex-1 truncate text-center font-medium text-[17px] text-ink"
            data-projects-heading
            tabIndex={-1}
          >
            {title}
          </h1>
          {menu ?? <span className="w-11 shrink-0" />}
        </header>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1000px] flex-1 flex-col gap-5 pt-3 pb-6 md:gap-[26px] md:px-8 md:pt-9 md:pb-12">
          <div
            className={cn(
              "flex items-center gap-3 max-md:hidden",
              isDesktopTitleHidden && open && "md:hidden"
            )}
          >
            {open ? null : <SidebarToggle className="size-10" />}
            {back}
            <h1
              className={cn(
                "min-w-0 flex-1 font-light text-[32px] text-ink tracking-[-0.02em]",
                isDesktopTitleHidden && "sr-only"
              )}
              data-projects-heading
              tabIndex={-1}
            >
              {title}
            </h1>
            {action}
          </div>
          {children}
        </div>
      </div>

      {footer ? (
        <div className="flex gap-2.5 border-rule border-t px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:hidden [@media(max-height:640px)]:pb-3">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
