import Link from "next/link";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { ArrowLeftIcon } from "@/app/subscription/_components/icons";
import { getTranslations } from "@/lib/i18n/translate";
import { BALANCE_PATH } from "../_lib/paths";

type ApiKeysTopNavProps = {
  /** The balance as text ("1 248,50 ₽"), or null when there is no balance row. */
  balanceText: string | null;
};

export async function ApiKeysTopNav({ balanceText }: ApiKeysTopNavProps) {
  const t = await getTranslations("apiKeys.topnav");

  return (
    <nav className={dash.topnav}>
      <Link className={dash.back} href={BALANCE_PATH}>
        <ArrowLeftIcon aria-label={t("back")} />
        {t("back")}
      </Link>
      <span className={dash.crumb}>
        {t("crumbAccount")}
        <span className={dash.crumbSep}>/</span>
        <span className={dash.crumbActive}>{t("crumbKeys")}</span>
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
