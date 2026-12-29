import type { ReactElement } from "react";
import shared from "@/components/site-v2/shared.module.css";
import { landingV2Russia } from "@/lib/marketing/landing-v2-content";
import {
  type ChargeExamplePrices,
  formatPriceRub,
} from "@/lib/marketing/landing-v2-prices";
import styles from "./sections.module.css";

export const RussiaSection = ({
  prices,
}: {
  prices: ChargeExamplePrices;
}): ReactElement => {
  const { vpn, payment, charges, support } = landingV2Russia;
  const rows = (["text", "image", "video"] as const).map((kind) => ({
    model: charges.models[kind],
    shortModel: charges.shortModels[kind],
    amount: formatPriceRub(prices[kind]),
  }));

  return (
    <section
      className={`${shared.wrap} ${shared.section}`}
      data-section="russia"
      id="easy"
    >
      <h2 className={shared.heading}>{landingV2Russia.title}</h2>
      <div className={styles.easy}>
        <article>
          <h3>{vpn.title}</h3>
          <div className={styles.address}>
            <span>
              <i aria-hidden="true" />
              {vpn.site}
            </span>
            <b>{vpn.state}</b>
          </div>
        </article>
        <article className={styles.outlined}>
          <h3>{payment.title}</h3>
          <div className={styles.payments}>
            {payment.cards.map((card) => (
              <span key={card}>{card}</span>
            ))}
            <span>{payment.topupOnly}</span>
          </div>
        </article>
        <article className={styles.outlined}>
          <h3>{charges.title}</h3>
          <ul className={styles.charges}>
            {rows.map((row) => (
              <li key={row.model}>
                <span className={shared.desktopOnly}>{row.model}</span>
                <span className={shared.phoneOnly}>{row.shortModel}</span>
                <b>{row.amount}</b>
              </li>
            ))}
          </ul>
        </article>
        <article>
          <h3>{support.title}</h3>
          <div className={styles.support}>
            <span>{support.question}</span>
            <b>{support.answer}</b>
          </div>
        </article>
      </div>
    </section>
  );
};
