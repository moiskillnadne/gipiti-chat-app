import Link from "next/link";

import { getTranslations } from "@/lib/i18n/server-translate";
import { DEVELOPERS_PATH } from "@/lib/marketing/developers-config";
import { API_KEYS_PAGE_PATH } from "@/lib/marketing/developers-content";

import styles from "../../developers.module.css";

/** The header of the public docs; the gated page has its own, with the balance and a keys button. */
export async function DocsPublicHeader() {
  const t = await getTranslations("developers.docs");
  const tHeader = await getTranslations("apiKeys.docs.header");

  return (
    <header className={styles.head} data-section="hero">
      <h1 className={styles.title}>{t("title")}</h1>
      <p className={styles.lede}>{tHeader("lede")}</p>
      <p className={styles.access}>
        {t("accessBefore")}
        <Link href={API_KEYS_PAGE_PATH} prefetch={false}>
          {t("keysLink")}
        </Link>
        {t("accessMiddle")}
        <Link href={DEVELOPERS_PATH}>{t("hubLink")}</Link>
        {t("accessAfter")}
      </p>
    </header>
  );
}
