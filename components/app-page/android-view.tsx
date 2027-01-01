import { Download, TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { CopyButton } from "./copy-button";
import { DownloadLink, DownloadStatus, DownloadSwap } from "./download-state";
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

const DownloadButtons = ({
  facts,
  label,
  meta,
}: {
  facts: AppPageFacts;
  label: string;
  meta: string;
}): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <>
      <DownloadLink abi="arm64-v8a" className={styles.button} placement="hero">
        <Download aria-hidden="true" size={20} />
        {label}
      </DownloadLink>
      <p className={styles.meta}>{meta}</p>
      {facts.oldFile && (
        <DownloadLink
          abi="armeabi-v7a"
          className={`${shared.textLink} ${styles.oldLink}`}
          placement="hero"
        >
          {t("downloadOld")}
        </DownloadLink>
      )}
    </>
  );
};

/** «Файл скачивается»: the same words wherever a download was started. */
const Status = (): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <DownloadStatus
      texts={{
        title: t("downloading"),
        hint: t("downloadingHint"),
        notStarted: t("notStarted"),
        again: t("downloadAgain"),
      }}
    />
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
                <Status />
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

/** The visitor came from the app to update it (`?from=app`). */
export const UpdateView = ({
  facts,
}: {
  facts: AppPageFacts;
}): ReactElement => {
  const t = useTranslations("appPage");
  const meta = t("updateMeta", {
    date: facts.date,
    size: facts.size,
    android: facts.android,
  });

  return (
    <>
      <div className={shared.wrap}>
        <div className={styles.column}>
          <PhoneHead title={t("updateTitle", { version: facts.version })} />
          <DownloadSwap
            after={<Status />}
            before={
              <>
                <p className={styles.lead}>{t("updateLead")}</p>
                <DownloadButtons
                  facts={facts}
                  label={t("downloadUpdate")}
                  meta={meta}
                />
              </>
            }
          />
          {facts.notes.length > 0 && (
            <>
              <h2 className={styles.subheading}>{t("whatsNew")}</h2>
              <ul className={styles.bullets}>
                {facts.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </>
          )}
          <h2 className={styles.subheading}>{t("howToUpdate")}</h2>
          <p className={styles.text}>{t("howToUpdateText")}</p>
        </div>
      </div>
      <PageEnd facts={facts} />
    </>
  );
};
