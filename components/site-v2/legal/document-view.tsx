import { Plus } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { siteLegalContent } from "@/lib/marketing/site-v2-legal-content";

import { DocumentOpeners } from "./document-openers";
import styles from "./legal.module.css";

export type DocumentSection = {
  /** The anchor of the section. */
  id: string;
  title: string;
  content: ReactNode;
};

/**
 * A long document: a table of contents beside sections that open and close.
 * Native `details`, so the whole text is in the page without scripts.
 */
export const DocumentView = ({
  sections,
}: {
  sections: DocumentSection[];
}): ReactElement => (
  <div className={styles.document}>
    <nav aria-labelledby="legal-toc-label" className={styles.toc}>
      <span className="sr-only" id="legal-toc-label">
        {siteLegalContent.tocLabel}
      </span>
      {sections.map(({ id, title }) => (
        <a href={`#${id}`} key={id}>
          {title}
        </a>
      ))}
    </nav>
    <div className={styles.sections}>
      <DocumentOpeners />
      {sections.map(({ id, title, content }, index) => (
        <details id={id} key={id} open={index === 0}>
          <summary>
            <h2>{title}</h2>
            <Plus aria-hidden="true" size={20} />
          </summary>
          <div className={styles.text}>{content}</div>
        </details>
      ))}
    </div>
  </div>
);
