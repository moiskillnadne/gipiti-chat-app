import Link from "next/link";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { ArrowLeftIcon } from "@/app/subscription/_components/icons";
import { getTranslations } from "@/lib/i18n/translate";
import { API_KEYS_PATH, BALANCE_PATH } from "../_lib/paths";

type ApiKeysTopNavProps = {
  /** Which page of the section this is; the docs page links back to the keys. */
  current?: "keys" | "docs";
  /** The balance as text ("1 248,50 ₽"), or null when there is no balance row. */
  balanceText: string | null;
};

export async function ApiKeysTopNav({
  balanceText,
  current = "keys",
}: ApiKeysTopNavProps) {
  const t = await getTranslations("apiKeys.topnav");

  return (
    <nav className={dash.topnav}>
      <Link
        className={dash.back}
        href={current === "docs" ? API_KEYS_PATH : BALANCE_PATH}
      >
        <ArrowLeftIcon aria-label={t("back")} />
        {t("back")}
      </Link>
      <span className={dash.crumb}>
        {t("crumbAccount")}
        <span className={dash.crumbSep}>/</span>
        {current === "docs" ? (
          <>
            <Link href={API_KEYS_PATH}>{t("crumbKeys")}</Link>
            <span className={dash.crumbSep}>/</span>
            <span className={dash.crumbActive}>{t("crumbDocs")}</span>
          </>
        ) : (
          <span className={dash.crumbActive}>{t("crumbKeys")}</span>
        )}
      </span>
      <div className={dash.navSpacer} />
      {balanceText && (
        <span className={`${dash.pill} ${dash.pillActive}`}>
          {t("balance", { amount: balanceText })}
        </span>
      )}
    </nav>
  );
}
