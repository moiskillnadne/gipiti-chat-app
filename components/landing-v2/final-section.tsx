import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import { landingV2Final } from "@/lib/marketing/landing-v2-content";

import styles from "./sections.module.css";
import shared from "./shared.module.css";

export const FinalSection = (): ReactElement => (
  <section className={styles.final} data-section="final">
    <h2 className={shared.heading}>{landingV2Final.title}</h2>
    <p className={shared.lead}>{landingV2Final.lead}</p>
    <TrackedLink
      className={`${shared.button} ${shared.accent}`}
      href="/register"
      placement="landing_cta"
      prefetch={false}
    >
      {landingV2Final.action}
    </TrackedLink>
  </section>
);
