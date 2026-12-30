import { TriangleAlert } from "lucide-react";

import { useTranslations } from "@/lib/i18n/translate";

import styles from "./external.module.css";
import { useFocusOnMount } from "./use-focus-on-mount";

/** What a right code takes away from an account with an unverified address. */
export function WipeWarning({
  moment,
}: {
  moment: "beforeCode" | "afterCode";
}) {
  const t = useTranslations("auth.external.wipeWarning");
  // After the code it replaces the field that had the focus.
  const ref = useFocusOnMount<HTMLDivElement>(moment === "afterCode");

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <output> holds no paragraphs
    <div
      className={`${styles.notice} ${styles.warning}`}
      data-testid="wipe-warning"
      ref={ref}
      role="status"
      tabIndex={-1}
    >
      <TriangleAlert aria-hidden="true" size={20} />
      <div>
        <p className={styles.noticeTitle}>{t("title")}</p>
        <p>{t(moment)}</p>
      </div>
    </div>
  );
}
