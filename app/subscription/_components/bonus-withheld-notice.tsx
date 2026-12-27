import Link from "next/link";
import styles from "@/components/billing/dashboard.module.css";
import { GiftIcon } from "@/components/billing/icons";
import { getTranslations } from "@/lib/i18n/translate";

const SUPPORT_HREF = "/legal/support";

/**
 * Tells an account that was refused the new-user bonuses (see
 * `decideSignupBonus`) why nothing is credited, and where to write if it is a
 * mistake. It does not say which rule matched.
 */
export async function BonusWithheldNotice() {
  const t = await getTranslations(
    "auth.subscription.balance.banner.bonusWithheld"
  );

  return (
    <div className={styles.banner}>
      <span className={styles.rewardGift}>
        <GiftIcon />
      </span>

      <div className={styles.bannerBody}>
        <b>{t("title")}</b>
        <span>{t("body")}</span>
      </div>

      <div className={styles.bannerActions}>
        <Link
          className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
          href={SUPPORT_HREF}
        >
          {t("supportLink")}
        </Link>
      </div>
    </div>
  );
}
