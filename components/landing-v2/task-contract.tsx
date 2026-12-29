import { Fragment, type ReactElement } from "react";

import {
  landingV2Examples,
  landingV2TasksSection,
} from "@/lib/marketing/landing-v2-content";

import { TaskFooter } from "./task-footer";
import styles from "./tasks.module.css";

/** The grey lines of the drawn contract page, as widths in percent. */
const PAGE_LINES = [
  { id: "top", widths: [60, 100, 88] },
  { id: "second", widths: [100, 72] },
  { id: "third", widths: [92, 100] },
  { id: "bottom", widths: [64, 100] },
];

export const ContractTask = (): ReactElement => {
  const { contract } = landingV2TasksSection;
  const { question, highlights, points } = landingV2Examples.tasks.contract;

  return (
    <div className={styles.contract}>
      <div className={styles.contractText}>
        <h3>{contract.title}</h3>
        <p>{contract.text}</p>
        <TaskFooter example={contract.repeat} />
      </div>
      <div className={styles.desk}>
        <div aria-hidden="true" className={styles.sheet}>
          {PAGE_LINES.map((group, index) => (
            <div className={styles.sheetGroup} key={group.id}>
              {group.widths.map((width) => (
                <i
                  key={`${group.id}-${width}`}
                  style={{ width: `${width}%` }}
                />
              ))}
              {highlights[index] && <b>{highlights[index]}</b>}
            </div>
          ))}
        </div>
        <div className={styles.reply}>
          <div className={styles.replyBubble}>{question}</div>
          <ul>
            {points.map((point) => (
              <li key={point.number}>
                <b>{point.clause}</b>
                {point.text}
              </li>
            ))}
          </ul>
        </div>
        {/* Phones get one short page instead of the two columns. */}
        <ul className={styles.digest}>
          <li aria-hidden="true" className={styles.blank} />
          {points.map((point) => (
            <Fragment key={point.number}>
              <li>
                <b>{point.number}</b>
                {point.short}
              </li>
              <li aria-hidden="true" className={styles.blank} />
            </Fragment>
          ))}
        </ul>
      </div>
    </div>
  );
};
