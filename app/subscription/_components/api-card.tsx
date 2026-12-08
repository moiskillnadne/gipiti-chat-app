import Link from "next/link";
import apiKeysStyles from "@/app/api-keys/_components/api-keys.module.css";
import {
  ArrowRightLineIcon,
  KeyIcon,
} from "@/app/api-keys/_components/key-icons";
import { API_KEYS_PATH } from "@/app/api-keys/_lib/paths";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./dashboard.module.css";

type ApiCardProps = {
  /** Active keys of the account; null when they could not be counted. */
  activeKeyCount: number | null;
};

/**
 * The way into the API keys page: a card on the balance page, shown only
 * while the feature is on for the visitor (the page decides that).
 */
export async function ApiCard({ activeKeyCount }: ApiCardProps) {
  const t = await getTranslations("apiKeys.card");
  const hasKeys = activeKeyCount !== null && activeKeyCount > 0;

  return (
    <section aria-labelledby="api-card-title" className={styles.card}>
      <div className={styles.cardHead}>
        <h3
          className={`${styles.cardTitle} ${apiKeysStyles.apiCardTitle}`}
          id="api-card-title"
        >
          {t("title")}
          <span className={apiKeysStyles.newTag}>{t("badge")}</span>
        </h3>
        {hasKeys && (
          <span className={styles.cardMeta}>
            {t("activeKeys", { count: activeKeyCount })}
          </span>
        )}
      </div>
      <div className={apiKeysStyles.apiCard}>
        <p className={apiKeysStyles.apiCardText}>{t("text")}</p>
        <Link
          className={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}
          href={API_KEYS_PATH}
        >
          {hasKeys ? <ArrowRightLineIcon /> : <KeyIcon />}
          {hasKeys ? t("manage") : t("create")}
        </Link>
      </div>
    </section>
  );
}
