import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "@/lib/i18n/translate";

const ACCOUNT_HREF = "/account";

/** The heading of a section; a phone also gets the way back to the list. */
export async function SectionHeader({ title }: { title: string }) {
  const t = await getTranslations("account");

  return (
    <header className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 lg:block">
      <Link
        aria-label={t("backToAccount")}
        className="flex size-11 items-center justify-center rounded-[12px] border border-rule bg-card lg:hidden"
        href={ACCOUNT_HREF}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <h1 className="text-center font-medium text-[17px] lg:text-left lg:font-light lg:text-[30px] lg:tracking-[-0.02em]">
        {title}
      </h1>
    </header>
  );
}
