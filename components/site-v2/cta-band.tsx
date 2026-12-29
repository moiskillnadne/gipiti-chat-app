import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";

import styles from "./cta-band.module.css";
import shared from "./shared.module.css";
import type { SignupAction } from "./signup-action";

type CtaBandProps = {
  title: string;
  lead: string;
  action: SignupAction;
};

/** The soft yellow call to sign up inside a page. The caller places it. */
export const CtaBand = ({
  title,
  lead,
  action,
}: CtaBandProps): ReactElement => (
  <section className={styles.band} data-section="cta">
    <div>
      <h2>{title}</h2>
      <p>{lead}</p>
    </div>
    <TrackedLink
      className={`${shared.button} ${styles.action}`}
      href={action.href ?? "/register"}
      placement={action.placement}
      prefetch={false}
    >
      {action.label}
    </TrackedLink>
  </section>
);
