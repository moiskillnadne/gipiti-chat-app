import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import shared from "@/components/site-v2/shared.module.css";
import {
  EMAIL_CONFIRM_BONUS_MAJOR_UNITS,
  ONBOARDING_QUIZ_BONUS_MAJOR_UNITS,
  WELCOME_GRANT_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { SUBSCRIPTION_PRICE_RUB } from "@/lib/marketing/landing-content";
import { landingV2Price } from "@/lib/marketing/landing-v2-content";
import {
  type CalculatorItem,
  formatPriceRub,
} from "@/lib/marketing/landing-v2-prices";
import { Calculator } from "./calculator";
import styles from "./price.module.css";

const BONUSES = [
  {
    amount: WELCOME_GRANT_MAJOR_UNITS,
    label: landingV2Price.bonusSteps.welcome,
  },
  {
    amount: EMAIL_CONFIRM_BONUS_MAJOR_UNITS,
    label: landingV2Price.bonusSteps.email,
  },
  {
    amount: ONBOARDING_QUIZ_BONUS_MAJOR_UNITS,
    label: landingV2Price.bonusSteps.quiz,
  },
];

export const PriceSection = ({
  items,
}: {
  items: CalculatorItem[];
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="pricing"
    id="pricing"
  >
    <h2 className={shared.heading}>{landingV2Price.title}</h2>
    <div className={styles.layout}>
      <div>
        <div className={styles.price}>
          {landingV2Price.price}
          <small>{landingV2Price.period}</small>
        </div>
        <p className={shared.lead}>{landingV2Price.lead}</p>
        <ul className={styles.points}>
          {landingV2Price.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </div>
      <Calculator budgetRub={SUBSCRIPTION_PRICE_RUB} items={items} />
    </div>
    <div className={styles.bonus}>
      <h3>{landingV2Price.bonusTitle}</h3>
      <ol>
        {BONUSES.map((bonus) => (
          <li key={bonus.label}>
            <b>{formatPriceRub(bonus.amount)}</b>
            {bonus.label}
          </li>
        ))}
      </ol>
      <TrackedLink
        className={shared.button}
        href="/register"
        placement="landing_pricing"
        prefetch={false}
      >
        {landingV2Price.bonusAction}
      </TrackedLink>
    </div>
  </section>
);
