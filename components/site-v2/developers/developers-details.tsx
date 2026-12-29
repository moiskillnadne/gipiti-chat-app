import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import type { DevelopersGuide } from "@/components/developers/developers-guides";
import {
  developersClientsSection,
  developersDifferencesSection,
  developersGuidesSection,
  developersUnsupportedSection,
} from "@/lib/marketing/developers-content";

import shared from "../shared.module.css";
import styles from "./developers.module.css";

const Block = ({
  section,
  title,
  children,
}: {
  /** A short name the heading's id is made from. */
  section: string;
  title: string;
  children: ReactNode;
}): ReactElement => {
  const headingId = `developers-${section}`;

  return (
    <section
      aria-labelledby={headingId}
      className={`${shared.wrap} ${shared.section}`}
      data-section={section}
    >
      <h2 className={shared.heading} id={headingId}>
        {title}
      </h2>
      {children}
    </section>
  );
};

export const DevelopersDifferences = (): ReactElement => (
  <Block section="differences" title={developersDifferencesSection.title}>
    <div className={styles.cards}>
      {developersDifferencesSection.cards.map((card) => (
        <article key={card.title}>
          <h3>{card.title}</h3>
          <p>{card.text}</p>
        </article>
      ))}
    </div>
  </Block>
);

export const DevelopersClients = (): ReactElement => (
  <Block section="clients" title={developersClientsSection.title}>
    <p className={shared.lead}>{developersClientsSection.text}</p>
    <p className={shared.lead}>{developersClientsSection.note}</p>
  </Block>
);

/** Blog posts of the developers category. Not rendered while there are none. */
export const DevelopersGuides = ({
  guides,
}: {
  guides: readonly DevelopersGuide[];
}): ReactElement | null =>
  guides.length === 0 ? null : (
    <Block section="guides" title={developersGuidesSection.title}>
      <div className={styles.guides}>
        {guides.map((guide) => (
          <Link href={`/blog/${guide.slug}`} key={guide.slug} prefetch={false}>
            <h3>{guide.title}</h3>
            <p>{guide.description}</p>
          </Link>
        ))}
      </div>
    </Block>
  );

export const DevelopersUnsupported = (): ReactElement => (
  <Block section="unsupported" title={developersUnsupportedSection.title}>
    <ul className={styles.unsupported}>
      {developersUnsupportedSection.items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </Block>
);
