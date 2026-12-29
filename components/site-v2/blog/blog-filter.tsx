"use client";

import { Fragment, type ReactElement, type ReactNode, useState } from "react";
import { ChipRow, chipClassName } from "@/components/site-v2/chips";
import { SectionHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import styles from "./index.module.css";

export type FilterTab = {
  /** `all` or a category. */
  id: string;
  label: string;
  /** How many articles the choice leaves, such as "14 статей". */
  count: string;
};

export type FilterEntry = { key: string; category: string; node: ReactNode };

type BlogFilterProps = {
  /** Empty while there are too few articles to filter. */
  tabs: FilterTab[];
  featured: FilterEntry | null;
  cards: FilterEntry[];
  developerRows: FilterEntry[];
  cardsTitle: string;
  developersTitle: string;
  allCount: string;
  emptyText: string;
};

const ALL = "all";

/** The category choice and the lists it narrows; the address does not change. */
export const BlogFilter = ({
  tabs,
  featured,
  cards,
  developerRows,
  cardsTitle,
  developersTitle,
  allCount,
  emptyText,
}: BlogFilterProps): ReactElement => {
  const [activeId, setActiveId] = useState(ALL);
  const isShown = (entry: FilterEntry): boolean =>
    activeId === ALL || entry.category === activeId;

  const shownFeatured = featured && isShown(featured) ? featured : null;
  const shownCards = cards.filter(isShown);
  const shownRows = developerRows.filter(isShown);
  const count = tabs.find((tab) => tab.id === activeId)?.count ?? allCount;
  const hasList = shownCards.length > 0 || shownRows.length > 0;

  return (
    <>
      {tabs.length > 0 ? (
        <div className={`${shared.wrap} ${styles.filters}`}>
          <ChipRow>
            {tabs.map((tab) => (
              <button
                aria-pressed={tab.id === activeId}
                className={chipClassName}
                key={tab.id}
                onClick={() => setActiveId(tab.id)}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </ChipRow>
        </div>
      ) : null}

      {shownFeatured ? (
        <section className={shared.wrap} data-section="featured">
          {shownFeatured.node}
        </section>
      ) : null}

      {hasList ? (
        <div className={`${shared.wrap} ${styles.listHeading}`}>
          <SectionHeading aside={count} title={cardsTitle} />
        </div>
      ) : null}

      {shownCards.length > 0 ? (
        <section className={shared.wrap} data-section="articles">
          <div className={styles.grid}>
            {shownCards.map((entry) => (
              <Fragment key={entry.key}>{entry.node}</Fragment>
            ))}
          </div>
        </section>
      ) : null}

      {shownRows.length > 0 ? (
        <section
          className={`${shared.wrap} ${styles.developers}`}
          data-section="developers"
        >
          <h2>{developersTitle}</h2>
          <ul>
            {shownRows.map((entry) => (
              <li key={entry.key}>{entry.node}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {shownFeatured || hasList ? null : (
        <p className={`${shared.wrap} ${styles.empty}`}>{emptyText}</p>
      )}
    </>
  );
};
