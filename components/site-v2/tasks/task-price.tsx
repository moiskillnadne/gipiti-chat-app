import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { taskPageContent } from "@/lib/marketing/task-landings/page-content";
import {
  getTaskPriceNotes,
  getTaskPriceRows,
} from "@/lib/marketing/task-landings/prices";
import type { TaskLanding } from "@/lib/marketing/task-landings/types";

import styles from "./tasks.module.css";

export const TaskPrice = ({
  landing,
  usdRubRate,
}: {
  landing: TaskLanding;
  usdRubRate: number | null;
}): ReactElement => {
  const rows = getTaskPriceRows(landing.price.rows, usdRubRate);

  return (
    <section
      className={`${shared.wrap} ${shared.section}`}
      data-section="pricing"
    >
      <h2 className={shared.heading}>{taskPageContent.priceTitle}</h2>
      <p className={shared.lead}>{landing.price.lead}</p>
      {rows.length > 0 ? (
        <dl className={styles.prices}>
          {rows.map((row) => (
            <div key={row.id}>
              <dt>{row.label}</dt>
              <dd>{row.price}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {getTaskPriceNotes(rows).map((note) => (
        <p className={styles.priceNote} key={note}>
          {note}
        </p>
      ))}
    </section>
  );
};

/** The links to the other landings by task. */
export const OtherTasks = ({
  landings,
}: {
  landings: readonly TaskLanding[];
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="other_tasks"
  >
    <h2 className={shared.heading}>{taskPageContent.otherTitle}</h2>
    <ul className={styles.tasks}>
      {landings.map((landing) => (
        <li key={landing.id}>
          <Link href={landing.path} prefetch={false}>
            <b>{landing.name}</b>
            <small>{landing.teaser}</small>
          </Link>
        </li>
      ))}
    </ul>
  </section>
);
