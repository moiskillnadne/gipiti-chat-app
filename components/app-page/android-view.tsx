import { TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { CopyButton } from "./copy-button";
import { DownloadButtons, DownloadStatusBlock } from "./download-block";
import { DownloadSwap } from "./download-state";
import { PageEnd } from "./page-end";
import { PhoneHead } from "./page-head";
import type { AppPageFacts } from "./page-model";
import { PhoneFeatures } from "./phone-features";
import { type StepFacts, StepList } from "./step-list";
import { WhyNote } from "./why-note";

const STEPS = ["download", "open", "allow", "install"] as const;
const NEXT_STEPS = ["open", "allow", "install"] as const;
const PAGE_ADDRESS = "https://gipiti.ru/app";

const InAppNotice = (): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <div className={`${styles.notice} ${styles.warning}`}>
      <TriangleAlert aria-hidden="true" size={20} />
      <div>
        <b className={styles.noticeTitle}>{t("inAppTitle")}</b>
        {t("inAppText")}
        <div className={styles.address}>
          <code>{t("inAppAddress")}</code>
          <CopyButton
            className={styles.outlineButton}
            labels={{
              copy: t("copy"),
              copied: t("copied"),
              failed: t("copyFailed"),
            }}
            value={PAGE_ADDRESS}
          />
        </div>
      </div>
    </div>
  );
};

/** An Android phone: the button, then the steps. Also inside Telegram or VK. */
export const AndroidView = ({
  facts,
  isInApp = false,
}: {
  facts: AppPageFacts;
  isInApp?: boolean;
}): ReactElement => {
  const t = useTranslations("appPage");
  const stepFacts: StepFacts = {
    fileName: facts.mainFile.name,
    size: facts.size,
  };
  const meta = t("meta", {
    version: facts.version,
    size: facts.size,
    android: facts.android,
  });
  const note = <p className={styles.stepsNote}>{t("stepsNote")}</p>;

  return (
    <>
      <div className={shared.wrap}>
        <div className={styles.column}>
          <PhoneHead title={t("title")} />
          <DownloadSwap
            after={
              <>
                <DownloadStatusBlock />
                <h2 className={styles.stepsHeading}>{t("nextTitle")}</h2>
                <StepList
                  facts={stepFacts}
                  firstNumber={2}
                  highlighted="open"
                  ids={NEXT_STEPS}
                />
              </>
            }
            before={
              <>
                <p className={styles.lead}>{t("lead")}</p>
                <DownloadButtons
                  facts={facts}
                  label={t("download")}
                  meta={meta}
                />
                {isInApp && <InAppNotice />}
                <h2 className={styles.stepsHeading}>{t("stepsTitle")}</h2>
                <StepList facts={stepFacts} ids={STEPS} />
              </>
            }
          />
          {note}
          <WhyNote />
        </div>
      </div>
      <PhoneFeatures />
      <PageEnd facts={facts} />
    </>
  );
};
