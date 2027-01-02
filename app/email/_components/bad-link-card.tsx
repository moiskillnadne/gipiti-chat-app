import { TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { getLinkButtonClass } from "./link-button-class";
import { LinkCard } from "./link-card";

const ACCOUNT_SECURITY_PATH = "/account/security";

export function BadLinkCard({
  shouldFocusTitle,
}: {
  shouldFocusTitle?: boolean;
}): ReactElement {
  const t = useTranslations("emailPreferences.page.badLink");

  return (
    <LinkCard
      icon={TriangleAlert}
      isWarning
      shouldFocusTitle={shouldFocusTitle}
      text={t("text")}
      title={t("title")}
    >
      <a className={getLinkButtonClass("ink")} href={ACCOUNT_SECURITY_PATH}>
        {t("action")}
      </a>
      <p className="mt-3 text-ink-3 text-sm leading-[1.45]">{t("help")}</p>
    </LinkCard>
  );
}
