import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

const ACCOUNT_HREF = "/account";
/** Where focus goes when what had it has left the page. */
export const SECTION_TITLE_ID = "account-section-title";

/** The heading of a section; a phone also gets the way back to the list. */
export function SectionHeader({
  title,
  back,
  headingLevel: Heading = "h1",
  action,
  isTitleHidden = false,
}: {
  title: string;
  /** The title is the user's own text, which Webvisor must not record. */
  isTitleHidden?: boolean;
  headingLevel?: "h1" | "h2";
  /**
   * For a page under a section: the way back is to that section. A phone has an
   * arrow named `label`, a desktop a link that reads `parent`.
   */
  back?: { href: string; label: string; parent: string };
  /** The section's own button, at the right of the title. */
  action?: ReactNode;
}) {
  const t = useTranslations("account");

  const header = (
    <header
      className={cn(
        "grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2",
        action ? "lg:flex lg:justify-between lg:gap-4" : "lg:block"
      )}
    >
      <Link
        aria-label={back?.label ?? t("backToAccount")}
        className="flex size-11 items-center justify-center rounded-[12px] border border-rule bg-card lg:hidden"
        href={back?.href ?? ACCOUNT_HREF}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <Heading
        className={cn(
          "line-clamp-2 min-w-0 text-center font-medium text-[17px] [overflow-wrap:anywhere] lg:line-clamp-none lg:text-left lg:font-light lg:text-[30px] lg:tracking-[-0.02em]",
          isTitleHidden && "ym-hide-content"
        )}
        id={SECTION_TITLE_ID}
        tabIndex={-1}
      >
        {title}
      </Heading>
      {action}
    </header>
  );

  if (!back) {
    return header;
  }

  return (
    <div className="flex flex-col lg:gap-1">
      <Link
        className="hidden min-h-11 items-center gap-2 self-start rounded-[10px] px-1 text-[15px] text-ink-2 hover:text-ink lg:inline-flex"
        href={back.href}
      >
        <ChevronLeft aria-hidden className="size-[18px]" />
        <span>{back.parent}</span>
      </Link>
      {header}
    </div>
  );
}
