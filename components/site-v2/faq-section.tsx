import type { ReactElement } from "react";
import styles from "./faq.module.css";
import { type FaqEntry, FaqItem } from "./faq-item";
import shared from "./shared.module.css";

type FaqListProps = {
  items: readonly FaqEntry[];
  trackingPage?: string;
};

/** The questions alone, for a page with its own heading or layout. */
export const FaqList = ({
  items,
  trackingPage,
}: FaqListProps): ReactElement => (
  <div className={styles.list}>
    {items.map((item) => (
      <FaqItem item={item} key={item.id} trackingPage={trackingPage} />
    ))}
  </div>
);

/** A section of its own: the heading beside the questions. */
export const FaqSection = ({
  title,
  ...list
}: FaqListProps & { title: string }): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section} ${styles.faq}`}
    data-section="faq"
    id="faq"
  >
    <h2 className={shared.heading}>{title}</h2>
    <FaqList {...list} />
  </section>
);
