import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { getLinkButtonClass, LinkCard } from "./link-card";

const ACCOUNT_SECURITY_PATH = "/account/security";

export function BadLinkCard(): ReactElement {
  const t = useTranslations("emailPreferences.page.badLink");

  return (
    <LinkCard
      icon={TriangleAlert}
      isWarning
      text={t("text")}
      title={t("title")}
    >
      <Link className={getLinkButtonClass("ink")} href={ACCOUNT_SECURITY_PATH}>
        {t("action")}
      </Link>
      <p className="mt-3 text-ink-3 text-sm leading-[1.45]">{t("help")}</p>
    </LinkCard>
  );
}
