import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { PageEnd } from "./page-end";
import { PhoneHead } from "./page-head";
import type { AppPageFacts } from "./page-model";
import { PhoneFeatures } from "./phone-features";
import { StepList } from "./step-list";

const STEPS = ["download", "open", "allow", "install"] as const;

/** The release's file cannot be had: nothing here downloads it. */
export const UnavailableView = ({
  facts,
}: {
  facts: AppPageFacts;
}): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <>
      <div className={shared.wrap}>
        <div className={styles.column}>
          <PhoneHead title={t("title")} />
          <div className={styles.notice} role="alert">
            <div>
              <b className={styles.noticeTitle}>{t("unavailableTitle")}</b>
              {t("unavailableText")}
              {/* A new request: the page is read again from the server. */}
              <a className={styles.inkButton} href="/app">
                {t("retry")}
              </a>
            </div>
          </div>
          <div className={styles.below}>
            <Link className={shared.textLink} href="/chat" prefetch={false}>
              {t("iosOpen")}
            </Link>
          </div>
          <h2 className={styles.stepsHeading}>{t("stepsTitle")}</h2>
          <StepList
            facts={{ fileName: facts.mainFile.name, size: facts.size }}
            ids={STEPS}
          />
        </div>
      </div>
      <PhoneFeatures />
      <PageEnd facts={facts} />
    </>
  );
};
