import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "@/lib/i18n/translate";

const ACCOUNT_HREF = "/account";
/** Where focus goes when what had it has left the page. */
export const SECTION_TITLE_ID = "account-section-title";

/** The heading of a section; a phone also gets the way back to the list. */
export function SectionHeader({
  title,
  back,
  headingLevel: Heading = "h1",
}: {
  title: string;
  headingLevel?: "h1" | "h2";
  /** For a page under a section: the way back is to that section. */
  back?: { href: string; label: string };
}) {
  const t = useTranslations("account");

  return (
    <header className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 lg:block">
      <Link
        aria-label={back?.label ?? t("backToAccount")}
        className="flex size-11 items-center justify-center rounded-[12px] border border-rule bg-card lg:hidden"
        href={back?.href ?? ACCOUNT_HREF}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <Heading
        className="text-center font-medium text-[17px] lg:text-left lg:font-light lg:text-[30px] lg:tracking-[-0.02em]"
        id={SECTION_TITLE_ID}
        tabIndex={-1}
      >
        {title}
      </Heading>
    </header>
  );
}
