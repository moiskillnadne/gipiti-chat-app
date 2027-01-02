import { FileDown, Globe } from "lucide-react";
import Image from "next/image";
import type { ReactElement, ReactNode } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { QrCode } from "./qr-code";

export type StepFacts = { fileName: string; size: string };

export type StepId = "scan" | "download" | "open" | "allow" | "install";

const StepWindow = ({
  id,
  facts,
}: {
  id: StepId;
  facts: StepFacts;
}): ReactElement => {
  const t = useTranslations("appPage.windows");
  const tPage = useTranslations("appPage");

  if (id === "scan") {
    return (
      <div className={`${styles.window} ${styles.qrWindow}`}>
        <QrCode className={styles.qr} label={tPage("qrLabel")} />
      </div>
    );
  }

  const windows: Record<Exclude<StepId, "scan">, ReactNode> = {
    download: (
      <>
        <b>{t("askTitle", { file: facts.fileName })}</b>
        <small>{t("askNote")}</small>
        <div className={styles.answers}>
          <span className={styles.muted}>{t("cancel")}</span>
          <span>{t("download")}</span>
        </div>
      </>
    ),
    open: (
      <>
        <div className={styles.line}>
          <span className={styles.fileIcon}>
            <FileDown size={20} strokeWidth={1.8} />
          </span>
          <div>
            <b>{facts.fileName}</b>
            <small>{t("downloaded", { size: facts.size })}</small>
          </div>
        </div>
        <div className={styles.answers}>
          <span>{t("open")}</span>
        </div>
      </>
    ),
    allow: (
      <>
        <div className={styles.line}>
          <span className={styles.fileIcon}>
            <Globe size={20} strokeWidth={1.8} />
          </span>
          <div>
            <b>{t("browser")}</b>
          </div>
        </div>
        <div className={`${styles.line} ${styles.divided}`}>
          <div>{t("allow")}</div>
          <span className={styles.switch} />
        </div>
      </>
    ),
    install: (
      <>
        <div className={styles.line}>
          <Image
            alt=""
            className={styles.icon}
            height={40}
            src="/images/app/icon.png"
            unoptimized
            width={40}
          />
          <div>
            <b>{t("appName")}</b>
            <small>{t("installQuestion")}</small>
          </div>
        </div>
        <div className={styles.answers}>
          <span className={styles.muted}>{t("cancel")}</span>
          <span>{t("install")}</span>
        </div>
      </>
    ),
  };

  return (
    <div aria-hidden="true" className={styles.window}>
      <div className={styles.sheet}>{windows[id]}</div>
    </div>
  );
};

/** The file's name breaks at its hyphen only when it does not fit on a line of its own. */
const StepText = ({
  id,
  fileName,
}: {
  id: StepId;
  fileName: string;
}): ReactNode => {
  const t = useTranslations("appPage.steps");
  const text = t(`${id}Text`, { file: fileName });
  const [before, after] = text.split(fileName);

  return after === undefined ? (
    text
  ) : (
    <>
      {before}
      <span className={styles.noBreak}>{fileName}</span>
      {after}
    </>
  );
};

/** The numbered steps of the installation, each with its window. */
export const StepList = ({
  ids,
  facts,
  firstNumber = 1,
  highlighted,
  isWide = false,
}: {
  ids: readonly StepId[];
  facts: StepFacts;
  firstNumber?: number;
  /** The step the visitor is on. */
  highlighted?: StepId;
  isWide?: boolean;
}): ReactElement => {
  const t = useTranslations("appPage.steps");

  return (
    <ol className={`${styles.steps} ${isWide ? styles.wideSteps : ""}`}>
      {ids.map((id, position) => (
        <li className={styles.step} key={id}>
          <StepWindow facts={facts} id={id} />
          <div className={styles.stepBody}>
            <span
              className={`${styles.number} ${id === highlighted ? styles.current : ""}`}
            >
              {firstNumber + position}
            </span>
            <div>
              <h3>{t(`${id}Title`)}</h3>
              <p>
                <StepText fileName={facts.fileName} id={id} />
              </p>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
};
