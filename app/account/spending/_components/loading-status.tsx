import { useTranslations } from "@/lib/i18n/translate";

/** Tells a screen reader that something is loading; it stays in the page. */
export function LoadingStatus({ isLoading }: { isLoading: boolean }) {
  const t = useTranslations("account.spending");

  return <output className="sr-only">{isLoading ? t("loading") : ""}</output>;
}
