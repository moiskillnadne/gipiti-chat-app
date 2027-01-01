import Image from "next/image";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import type { AppPageFacts } from "./page-model";

const AppIcon = ({
  size,
  className,
}: {
  size: number;
  className?: string;
}): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <Image
      alt={t("iconAlt")}
      className={`${styles.icon} ${className ?? ""}`}
      height={size}
      priority
      src="/images/app/icon.png"
      unoptimized
      width={size}
    />
  );
};

/** The icon beside the heading, on a phone. */
export const PhoneHead = ({ title }: { title: string }): ReactElement => (
  <div className={styles.headRow}>
    <AppIcon size={72} />
    <h1 className={styles.title}>{title}</h1>
  </div>
);

/** The heading of a computer, with the facts of the release beside it. */
export const DesktopHead = ({
  facts,
}: {
  facts: AppPageFacts;
}): ReactElement => {
  const t = useTranslations("appPage");
  const rows = [
    [
      t("versionLabel"),
      t("versionValue", { version: facts.version, date: facts.date }),
    ],
    [t("sizeLabel"), facts.size],
    [t("androidLabel"), t("androidValue", { android: facts.android })],
  ];

  return (
    <section className={`${shared.wrap} ${styles.desktopHead}`}>
      <div className={styles.desktopTitleRow}>
        <AppIcon className={styles.desktopIcon} size={104} />
        <div>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.desktopLead}>{t("lead")}</p>
        </div>
      </div>
      <dl className={styles.facts}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
