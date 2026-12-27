import Link from "next/link";
import styles from "@/components/billing/dashboard.module.css";
import { ArrowLeftIcon } from "@/components/billing/icons";
import { getTranslations } from "@/lib/i18n/translate";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import { StatusPill } from "./status-pill";

type SubscriptionTopNavProps = {
  state: BalanceViewState;
};

export async function SubscriptionTopNav({ state }: SubscriptionTopNavProps) {
  const t = await getTranslations("auth.subscription.dashboard.topnav");

  return (
    <nav className={styles.topnav}>
      <Link className={styles.back} href="/">
        <ArrowLeftIcon aria-label={t("back")} />
        {t("back")}
      </Link>
      <span className={styles.crumb}>
        {t("crumbAccount")}
        <span className={styles.crumbSep}>/</span>
        <span className={styles.crumbActive}>{t("crumbSubscription")}</span>
      </span>
      <div className={styles.navSpacer} />
      <StatusPill state={state} />
    </nav>
  );
}
