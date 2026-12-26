"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

const CHAT_HREF = "/chat";

/**
 * The frame of the account. On a phone the home shows the column alone and a
 * section shows the section alone; on a desktop both stand side by side. The
 * column is mounted once either way.
 */
export function AccountShell({
  column,
  children,
}: {
  column: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("account");
  const isSection = useSelectedLayoutSegment() !== null;

  return (
    <main className="min-h-dvh bg-paper text-ink lg:flex">
      <div
        className={cn(
          "w-full px-4 pb-8 lg:w-[360px] lg:shrink-0 lg:bg-paper-2 lg:px-6 lg:pt-5",
          isSection && "max-lg:hidden"
        )}
      >
        <div className="mx-auto flex max-w-[560px] flex-col lg:gap-6">
          <Link
            className="hidden min-h-11 items-center gap-2 self-start rounded-[10px] px-1 text-[15px] text-ink-2 hover:text-ink lg:inline-flex"
            href={CHAT_HREF}
          >
            <ChevronLeft aria-hidden className="size-[18px]" />
            <span>{t("backToChat")}</span>
          </Link>
          {!isSection && (
            <header className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 py-3 lg:contents">
              <Link
                aria-label={t("backToChatLabel")}
                className="flex size-11 items-center justify-center rounded-[12px] border border-rule bg-card lg:hidden"
                href={CHAT_HREF}
              >
                <ChevronLeft aria-hidden className="size-5" />
              </Link>
              <h1 className="text-center font-medium text-[17px] lg:sr-only">
                {t("title")}
              </h1>
            </header>
          )}
          <div className="pt-3 lg:pt-0">{column}</div>
        </div>
      </div>
      <div
        className={cn(
          "min-w-0 flex-1 px-4 pt-3 pb-8 lg:px-10 lg:pt-8 lg:pb-12",
          !isSection && "max-lg:hidden"
        )}
        data-testid="account-content"
      >
        <div className="mx-auto max-w-[720px]">{children}</div>
      </div>
    </main>
  );
}
