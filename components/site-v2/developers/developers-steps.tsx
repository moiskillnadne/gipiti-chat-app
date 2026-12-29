import type { ReactElement } from "react";

import { StepText } from "@/components/developers/developers-steps";
import { developersStepsSection } from "@/lib/marketing/developers-content";

import shared from "../shared.module.css";
import styles from "./developers.module.css";

export const DevelopersSteps = (): ReactElement => (
  <section
    aria-labelledby="developers-steps"
    className={`${shared.wrap} ${shared.section}`}
    data-section="steps"
  >
    <h2 className={shared.heading} id="developers-steps">
      {developersStepsSection.title}
    </h2>
    <ol className={styles.steps}>
      {developersStepsSection.steps.map((step, index) => (
        <li key={step.title}>
          <i aria-hidden="true">{index + 1}</i>
          <h3>{step.title}</h3>
          <p>
            <StepText linkClassName={styles.stepLink} step={step} />
          </p>
        </li>
      ))}
    </ol>
  </section>
);
