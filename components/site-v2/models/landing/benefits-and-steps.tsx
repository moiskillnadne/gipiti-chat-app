import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { sectionCopy } from "@/lib/marketing/model-landings/shared";
import type { ModelLanding } from "@/lib/marketing/model-landings/types";
import { modelLandingContent } from "@/lib/marketing/models-page-content";

import styles from "./landing.module.css";

export const Benefits = ({
  landing,
}: {
  landing: ModelLanding;
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="benefits"
  >
    <h2 className={shared.heading}>
      {modelLandingContent.benefitsTitle(landing.name)}
    </h2>
    <p className={shared.lead}>{sectionCopy[landing.kind].benefitsSub}</p>
    <ul className={styles.benefits}>
      {landing.benefits.map((benefit) => (
        <li key={benefit.title}>
          <h3>{benefit.title}</h3>
          <p>{benefit.text}</p>
        </li>
      ))}
    </ul>
  </section>
);

export const Steps = ({ landing }: { landing: ModelLanding }): ReactElement => (
  <section className={`${shared.wrap} ${shared.section}`} data-section="steps">
    <h2 className={shared.heading}>
      {modelLandingContent.stepsTitle(landing.name)}
    </h2>
    <p className={shared.lead}>{sectionCopy[landing.kind].stepsSub}</p>
    <ol className={styles.steps}>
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
