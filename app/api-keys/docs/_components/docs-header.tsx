import Link from "next/link";
import { API_KEYS_PATH } from "@/app/account/api-keys/_lib/paths";
import { KeyIcon } from "@/components/api-docs/key-icons";
import dash from "@/components/billing/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";

export async function DocsHeader() {
  const t = await getTranslations("apiKeys.docs.header");

  return (
    <header className={dash.head}>
      <div>
        <h1 className={dash.headTitle}>
          {t("title")} <em>{t("titleEm")}</em>
        </h1>
        <p className={dash.headLede}>{t("lede")}</p>
      </div>
      <Link className={`${dash.btn} ${dash.btnOutline}`} href={API_KEYS_PATH}>
        <KeyIcon />
        {t("toKeys")}
      </Link>
    </header>
  );
}
