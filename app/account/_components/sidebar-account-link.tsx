"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { User } from "next-auth";

import { useSidebar } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  OVERFLOW_TOOLTIP_CONTENT_CLASS,
  useOverflowTooltip,
} from "@/hooks/use-overflow-tooltip";
import { useTranslations } from "@/lib/i18n/translate";
import { SidebarBalance } from "./sidebar-balance";

const EMAIL_TOOLTIP_DELAY_MS = 400;

/** The sidebar footer of the new account area: one link to `/account`. */
export function SidebarAccountLink({ user }: { user: User }) {
  const t = useTranslations("common.navigation");
  const { isMobile, setOpenMobile } = useSidebar();
  const emailTooltip = useOverflowTooltip();
  const displayName = user.email ?? t("account");

  return (
    <div className="border-rule border-t">
      <Tooltip
        delayDuration={EMAIL_TOOLTIP_DELAY_MS}
        onOpenChange={emailTooltip.onOpenChange}
        open={emailTooltip.isOpen}
      >
        <TooltipTrigger asChild>
          <Link
            className="focus-visible:-outline-offset-2 flex min-w-0 items-center gap-3 px-4 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] transition-colors duration-fast ease-canon hover:bg-paper-3"
            data-testid="user-nav-button"
            href="/account"
            onClick={() => setOpenMobile(false)}
          >
            {/* A letter, not a picture: the email stays on this site. */}
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-citrus font-medium text-[17px] text-ink"
              data-testid="user-initial"
            >
              {displayName.charAt(0).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="sr-only">{t("openAccount")} </span>
              <span
                className="block truncate font-medium text-[15px] text-ink leading-5 [@media(hover:none)]:whitespace-normal [@media(hover:none)]:[overflow-wrap:anywhere]"
                data-testid="user-email"
                ref={emailTooltip.textRef}
              >
                {displayName}
              </span>
              <SidebarBalance user={user} />
            </span>
            <ChevronRight
              aria-hidden
              className="size-[18px] shrink-0 text-ink-3"
            />
          </Link>
        </TooltipTrigger>
        <TooltipContent
          align="start"
          className={OVERFLOW_TOOLTIP_CONTENT_CLASS}
          side={isMobile ? "top" : "right"}
        >
          {displayName}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
