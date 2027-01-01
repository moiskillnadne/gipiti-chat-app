import { Download } from "lucide-react";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { DownloadLink, DownloadStatus } from "./download-state";
import type { AppPageFacts } from "./page-model";

export const DownloadButtons = ({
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
export const DownloadStatusBlock = (): ReactElement => {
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
