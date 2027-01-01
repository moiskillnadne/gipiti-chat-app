import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { DownloadButtons, DownloadStatusBlock } from "./download-block";
import { DownloadSwap } from "./download-state";
import { PageEnd } from "./page-end";
import { PhoneHead } from "./page-head";
import type { AppPageFacts } from "./page-model";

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
          <DownloadStatusBlock />
          <DownloadSwap
            after={null}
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
