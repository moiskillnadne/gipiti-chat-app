import type { ReactElement } from "react";
import cards from "@/components/site-v2/models/landing/landing.module.css";
import shared from "@/components/site-v2/shared.module.css";
import { taskPageContent } from "@/lib/marketing/task-landings/page-content";
import type { TaskLanding } from "@/lib/marketing/task-landings/types";

import styles from "./tasks.module.css";

export const TaskSteps = ({
  landing,
}: {
  landing: TaskLanding;
}): ReactElement => (
  <section className={`${shared.wrap} ${shared.section}`} data-section="steps">
    <h2 className={shared.heading}>{taskPageContent.stepsTitle}</h2>
    <ol className={`${cards.steps} ${styles.threeSteps}`}>
      {landing.steps.map((step, position) => (
        <li key={step.title}>
          <span aria-hidden="true">{position + 1}</span>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
        </li>
      ))}
    </ol>
  </section>
);

export const TaskBenefits = ({
  landing,
}: {
  landing: TaskLanding;
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="benefits"
  >
    <h2 className={shared.heading}>{landing.benefitsTitle}</h2>
    <ul className={cards.benefits}>
      {landing.benefits.map((benefit) => (
        <li key={benefit.title}>
          <h3>{benefit.title}</h3>
          <p>{benefit.text}</p>
        </li>
      ))}
    </ul>
  </section>
);
