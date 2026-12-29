import type { ReactElement, ReactNode } from "react";

import styles from "./headings.module.css";

/** The `h1` of a new page and the line under it. The caller wraps it. */
export const PageHeading = ({
  title,
  lead,
  isUnderBreadcrumbs = false,
}: {
  title: ReactNode;
  lead?: ReactNode;
  isUnderBreadcrumbs?: boolean;
}): ReactElement => (
  <div
    className={`${styles.page} ${isUnderBreadcrumbs ? styles.underTrail : ""}`}
  >
    <h1>{title}</h1>
    {lead ? <p>{lead}</p> : null}
  </div>
);

/** An `h2`, with something small at the right end, such as a count. */
export const SectionHeading = ({
  title,
  aside,
}: {
  title: ReactNode;
  aside?: ReactNode;
}): ReactElement => (
  <div className={styles.section}>
    <h2>{title}</h2>
    {aside ? <span>{aside}</span> : null}
  </div>
);
