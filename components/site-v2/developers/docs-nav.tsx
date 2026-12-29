import type { ReactElement } from "react";

import { getTranslations } from "@/lib/i18n/server-translate";
import {
  developersDocsNavLabel,
  developersUnsupportedSection,
} from "@/lib/marketing/developers-content";

import styles from "./docs.module.css";

const LABEL_ID = "docs-nav-label";

/** The sections of the docs, in the order of the page, named as their headings. */
export const DocsNav = async (): Promise<ReactElement> => {
  const t = await getTranslations("apiKeys.docs");
  const sections = [
    { id: "docs-generic-title", label: t("generic.title") },
    { id: "docs-cursor-title", label: t("cursor.title") },
    { id: "docs-models-title", label: t("models.title") },
    { id: "docs-limits-title", label: t("limits.title") },
    {
      id: "docs-unsupported-title",
      label: developersUnsupportedSection.title,
    },
    { id: "docs-prompt-cache-title", label: t("promptCache.title") },
    { id: "docs-answer-errors-title", label: t("answerErrors.title") },
    { id: "docs-errors-title", label: t("errors.title") },
  ];

  return (
    <nav aria-labelledby={LABEL_ID} className={styles.nav}>
      <p className="sr-only" id={LABEL_ID}>
        {developersDocsNavLabel}
      </p>
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>{section.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
};
