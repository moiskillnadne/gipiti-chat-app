import { TriangleAlert } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

import styles from "./external.module.css";

/** What a right code takes away from an account with an unverified address. */
export function WipeWarning({
  moment,
}: {
  moment: "beforeCode" | "afterCode";
}) {
  const t = useTranslations("auth.external.wipeWarning");

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <output> holds no paragraphs
    <div
      className={`${styles.notice} ${styles.warning}`}
      data-testid="wipe-warning"
      role="status"
    >
      <TriangleAlert aria-hidden="true" size={20} />
      <div>
        <p className={styles.noticeTitle}>{t("title")}</p>
        <p>{t(moment)}</p>
      </div>
    </div>
  );
}
