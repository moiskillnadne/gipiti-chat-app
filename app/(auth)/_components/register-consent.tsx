import Link from "next/link";
import { useTranslations } from "@/lib/i18n/translate";

const LINK_CLASS_NAME = "underline underline-offset-2 hover:text-gray-800";

/**
 * What creating an account agrees to. The documents open in a new tab, so that
 * reading them does not empty the form.
 */
export function RegisterConsent({
  intro,
  className = "text-balance text-center text-gray-600 text-xs",
  testId = "register-consent",
}: {
  /** Other first words, when the sentence is about more than this form. */
  intro?: string;
  className?: string;
  testId?: string;
}) {
  const t = useTranslations("auth.register.consent");

  return (
    <p className={className} data-testid={testId}>
      {intro ?? t("intro")}{" "}
      <Link
        className={LINK_CLASS_NAME}
        href="/legal/offer"
        rel="noopener"
        target="_blank"
      >
        {t("offer")}
      </Link>{" "}
      {t("and")}{" "}
      <Link
        className={LINK_CLASS_NAME}
        href="/legal/privacy"
        rel="noopener"
        target="_blank"
      >
        {t("privacy")}
      </Link>
      {intro && "."}
    </p>
  );
}
