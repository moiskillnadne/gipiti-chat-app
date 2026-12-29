import Link from "next/link";
import type { ReactElement } from "react";

import type { FeaturedPriceRow } from "@/components/developers/developers-pricing";
import { developersPricingSection } from "@/lib/marketing/developers-content";

import shared from "../shared.module.css";
import styles from "./developers.module.css";

const { columns } = developersPricingSection;

export const DevelopersPricing = ({
  rows,
}: {
  /** Empty when the prices could not be read: the table is then not shown. */
  rows: readonly FeaturedPriceRow[];
}): ReactElement => (
  <section
    aria-labelledby="developers-pricing"
    className={`${shared.wrap} ${shared.section}`}
    data-section="pricing"
  >
    <h2 className={shared.heading} id="developers-pricing">
      {developersPricingSection.title}
    </h2>
    <div className={rows.length > 0 ? styles.pricing : styles.pricingAlone}>
      {rows.length > 0 ? (
        <table className={styles.prices}>
          <caption className="sr-only">
            {developersPricingSection.caption}
          </caption>
          <thead>
            <tr>
              <th scope="col">{columns.model}</th>
              <th scope="col">{columns.input}</th>
              <th scope="col">{columns.output}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td>{row.inputText}</td>
                <td>{row.outputText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className={styles.priceText}>
        <p>{developersPricingSection.text}</p>
        <p className={styles.priceNote}>{developersPricingSection.note}</p>
        <Link
          className={shared.textLink}
          href={developersPricingSection.allModelsLink.href}
          prefetch={false}
        >
          {developersPricingSection.allModelsLink.label}
        </Link>
      </div>
    </div>
  </section>
);
