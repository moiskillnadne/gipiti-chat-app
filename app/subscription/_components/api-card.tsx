import Link from "next/link";
import {
  ArrowRightLineIcon,
  KeyIcon,
} from "@/app/api-keys/_components/key-icons";
import {
  API_KEYS_PATH,
  MANAGE_SUBSCRIPTION_PATH,
} from "@/app/api-keys/_lib/paths";
import { getTranslations } from "@/lib/i18n/translate";
import cardStyles from "./api-card.module.css";
import styles from "./dashboard.module.css";

type ApiCardProps = {
  /** Active keys of the account; null when they could not be counted. */
  activeKeyCount: number | null;
  /** This month's spend of all keys, already formatted; null when unknown. */
  spentThisMonthText: string | null;
  /** Set while the account has paid less than keys need; formatted texts. */
  purchaseProgress?: {
    paidText: string;
    requiredText: string;
    canTopUp: boolean;
  } | null;
};

/**
 * The way into the API keys page: a card on the balance page, shown only
 * while the feature is on for the visitor (the page decides that).
 */
export async function ApiCard({
  activeKeyCount,
  spentThisMonthText,
  purchaseProgress = null,
}: ApiCardProps) {
  const t = await getTranslations("apiKeys.card");
  const hasKeys = activeKeyCount !== null && activeKeyCount > 0;
  const isPurchaseRequired = purchaseProgress !== null;

  return (
    <section aria-labelledby="api-card-title" className={styles.card}>
      <div className={styles.cardHead}>
        <h3
          className={`${styles.cardTitle} ${cardStyles.apiCardTitle}`}
          id="api-card-title"
        >
          {t("title")}
          <span className={cardStyles.newTag}>{t("badge")}</span>
        </h3>
        {hasKeys && (
          <span className={styles.cardMeta}>
            {spentThisMonthText
              ? t("activeKeysWithSpend", {
                  count: activeKeyCount,
                  amount: spentThisMonthText,
                })
              : t("activeKeys", { count: activeKeyCount })}
          </span>
        )}
      </div>
      <div className={cardStyles.apiCard}>
        <p className={cardStyles.apiCardText}>
          {purchaseProgress
            ? t(
                purchaseProgress.canTopUp
                  ? "purchaseText"
                  : "purchaseTextSubscriptionOnly",
                {
                  paid: purchaseProgress.paidText,
                  required: purchaseProgress.requiredText,
                }
              )
            : t("text")}
        </p>
        <Link
          className={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}
          href={isPurchaseRequired ? MANAGE_SUBSCRIPTION_PATH : API_KEYS_PATH}
        >
          {hasKeys || isPurchaseRequired ? <ArrowRightLineIcon /> : <KeyIcon />}
          {isPurchaseRequired && t("subscribe")}
          {!isPurchaseRequired && (hasKeys ? t("manage") : t("create"))}
        </Link>
      </div>
    </section>
  );
}
