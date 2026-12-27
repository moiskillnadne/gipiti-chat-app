"use client";

import Link from "next/link";
import { DOCS_PATH } from "@/app/account/api-keys/_lib/paths";
import styles from "@/components/api-docs/api-keys.module.css";
import { ArrowRightLineIcon, KeyIcon } from "@/components/api-docs/key-icons";
import dash from "@/components/billing/dashboard.module.css";
import { PlusIcon } from "@/components/billing/icons";
import { useTranslations } from "@/lib/i18n/translate";

/** Product names, not UI text: they are the same in every language. */
const EXAMPLE_APPS = ["Cursor", "Open WebUI", "n8n"] as const;

type ApiKeysEmptyStateProps = {
  onCreate: () => void;
  /** False at the key limit, which cannot happen for an empty list but is cheap to honour. */
  canCreate: boolean;
};

export function ApiKeysEmptyState({
  onCreate,
  canCreate,
}: ApiKeysEmptyStateProps) {
  const t = useTranslations("apiKeys.empty");

  return (
    <section className={styles.stateCard}>
      <span className={styles.orb}>
        <KeyIcon />
      </span>
      <h2>{t("title")}</h2>
      <p className={styles.stateText}>{t("text")}</p>
      <ul className={styles.chips}>
        {EXAMPLE_APPS.map((app) => (
          <li className={styles.chip} key={app}>
            {app}
          </li>
        ))}
      </ul>
      <button
        className={`${dash.btn} ${dash.btnPrimary}`}
        disabled={!canCreate}
        onClick={onCreate}
        type="button"
      >
        <PlusIcon />
        {t("createFirst")}
      </button>
      <Link className={styles.docsLink} href={DOCS_PATH}>
        {t("howItWorks")}
        <ArrowRightLineIcon />
      </Link>
    </section>
  );
}
