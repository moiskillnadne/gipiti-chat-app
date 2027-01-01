import { Smartphone } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { PhoneHead } from "./page-head";
import { PhoneFeatures } from "./phone-features";

/** An iPhone or iPad: there is no app for it yet. */
export const IosView = (): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <>
      <div className={shared.wrap}>
        <div className={styles.column}>
          <PhoneHead title={t("iosTitle")} />
          <p className={styles.lead}>{t("iosLead")}</p>
          <Link className={styles.button} href="/chat" prefetch={false}>
            {t("iosOpen")}
          </Link>
          <p className={styles.meta}>{t("iosNote")}</p>
          <div className={`${styles.notice} ${styles.androidNote}`}>
            <Smartphone aria-hidden="true" size={20} />
            <div>
              <b className={styles.noticeTitle}>{t("iosAndroidTitle")}</b>
              {t("iosAndroidText")}
            </div>
          </div>
        </div>
      </div>
      <PhoneFeatures />
      <div className={styles.end} />
    </>
  );
};
