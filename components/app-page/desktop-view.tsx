import { Download } from "lucide-react";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { DownloadLink } from "./download-state";
import { PageEnd } from "./page-end";
import { DesktopHead } from "./page-head";
import type { AppPageFacts } from "./page-model";
import { PhoneFeatures } from "./phone-features";
import { StepList } from "./step-list";
import { WhyNote } from "./why-note";

const STEPS = ["scan", "open", "allow", "install"] as const;

/** For a computer, and for whatever could not be told apart. */
export const DesktopView = ({
  facts,
}: {
  facts: AppPageFacts;
}): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <>
      <DesktopHead facts={facts} />
      <div className={shared.wrap}>
        {/* For the outline alone: the drawing has no heading here. */}
        <h2 className="sr-only">{t("stepsTitle")}</h2>
        <StepList
          facts={{ fileName: facts.mainFile.name, size: facts.size }}
          highlighted="scan"
          ids={STEPS}
          isWide
        />
        <div className={styles.stepsFoot}>
          <p className={styles.stepsNote}>{t("stepsNote")}</p>
          <div>
            <DownloadLink
              abi="arm64-v8a"
              className={shared.textLink}
              placement="steps"
            >
              <Download aria-hidden="true" size={18} />
              {t("downloadToComputer")}
            </DownloadLink>
            {facts.oldFile && (
              <DownloadLink
                abi="armeabi-v7a"
                className={`${shared.textLink} ${styles.oldLink}`}
                placement="steps"
              >
                {t("downloadOld")}
              </DownloadLink>
            )}
          </div>
        </div>
        <WhyNote />
      </div>
      <PhoneFeatures />
      <PageEnd facts={facts} />
    </>
  );
};
