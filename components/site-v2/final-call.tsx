import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import styles from "./final-call.module.css";
import shared from "./shared.module.css";
import type { SignupAction } from "./signup-action";

type FinalCallProps = {
  title: string;
  lead: string;
  action: SignupAction;
  /** A short line of terms, such as how one pays. */
  note?: string;
};

/** The centred call to sign up at the end of a page. */
export const FinalCall = ({
  title,
  lead,
  action,
  note,
}: FinalCallProps): ReactElement => (
  <section className={styles.final} data-section="cta">
    <h2 className={shared.heading}>{title}</h2>
    <p className={shared.lead}>{lead}</p>
    <TrackedLink
      className={`${shared.button} ${shared.accent}`}
      href={action.href ?? "/register"}
      placement={action.placement}
      prefetch={false}
    >
      {action.label}
    </TrackedLink>
    {note ? <p className={styles.note}>{note}</p> : null}
  </section>
);
