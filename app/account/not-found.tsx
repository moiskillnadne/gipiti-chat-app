import Link from "next/link";
import { useTranslations } from "@/lib/i18n/translate";

/**
 * A section that does not exist, inside the account's frame. The account's own
 * flag being off is thrown by the layout and shows the site's 404 instead.
 */
export default function AccountNotFound() {
  const t = useTranslations("account.notFound");

  return (
    <div className="flex flex-col items-start gap-3">
      <h1 className="font-medium text-[17px] lg:font-light lg:text-[30px] lg:tracking-[-0.02em]">
        {t("title")}
      </h1>
      <p className="text-ink-2 text-sm leading-[1.5]">{t("text")}</p>
      <Link
        className="inline-flex min-h-11 items-center font-medium text-sm underline underline-offset-4"
        href="/account"
      >
        {t("link")}
      </Link>
    </div>
  );
}
