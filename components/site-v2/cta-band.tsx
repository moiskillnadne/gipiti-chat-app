import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";

import styles from "./cta-band.module.css";
import shared from "./shared.module.css";
import type { SignupAction } from "./signup-action";

type CtaBandProps = {
  title: string;
  lead: string;
  action: SignupAction;
  /** A short line of terms, such as how one pays. */
  note?: string;
};

/** The soft yellow call to sign up inside a page. The caller places it. */
export const CtaBand = ({
  title,
  lead,
  action,
  note,
}: CtaBandProps): ReactElement => (
  <section className={styles.band} data-section="cta">
    <div>
      <h2>{title}</h2>
      <p>{lead}</p>
      {note ? <p className={styles.note}>{note}</p> : null}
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
