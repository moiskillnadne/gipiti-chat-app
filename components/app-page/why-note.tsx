import { Info } from "lucide-react";
import type { ReactElement } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";

export const WhyNote = (): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <div className={styles.why}>
      <Info aria-hidden="true" size={24} strokeWidth={1.8} />
      <div>
        <h3>{t("whyTitle")}</h3>
        <p>{t("whyText")}</p>
      </div>
    </div>
  );
};
