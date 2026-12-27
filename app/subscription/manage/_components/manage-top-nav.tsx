import Link from "next/link";
import dash from "@/components/billing/dashboard.module.css";
import { ArrowLeftIcon } from "@/components/billing/icons";
import { getTranslations } from "@/lib/i18n/translate";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import { StatusPill } from "../../_components/status-pill";

type ManageTopNavProps = {
  state: BalanceViewState;
};

export async function ManageTopNav({ state }: ManageTopNavProps) {
  const t = await getTranslations("auth.subscription.manage.topnav");

  return (
    <nav className={dash.topnav}>
      <Link className={dash.back} href="/subscription">
        <ArrowLeftIcon aria-label={t("back")} />
        {t("back")}
      </Link>
      <span className={dash.crumb}>
        {t("crumbSubscription")}
        <span className={dash.crumbSep}>/</span>
        <span className={dash.crumbActive}>{t("crumbManage")}</span>
      </span>
      <div className={dash.navSpacer} />
      <StatusPill state={state} />
    </nav>
  );
}
