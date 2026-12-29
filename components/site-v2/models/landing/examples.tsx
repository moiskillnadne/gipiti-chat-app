import type { CSSProperties, ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { sectionCopy } from "@/lib/marketing/model-landings/shared";
import type {
  LandingAudienceCard,
  LandingMediaSample,
  ModelLanding,
} from "@/lib/marketing/model-landings/types";
import { modelLandingContent } from "@/lib/marketing/models-page-content";

import { Emphasis } from "../emphasis";
import { MediaView } from "../media-view";
import styles from "./landing.module.css";

const EXAMPLE_SIZES = "(min-width: 1001px) 370px, 100vw";

/** The whole render in its own proportions, centred on a stage of one height. */
const Render = ({ sample }: { sample: LandingMediaSample }): ReactElement => (
  <div className={styles.stage}>
    <div
      className={styles.shot}
      style={{ "--ratio": sample.width / sample.height } as CSSProperties}
    >
      <MediaView sample={sample} sizes={EXAMPLE_SIZES} />
    </div>
  </div>
);

/** A render where the model has one, else the exchange it stands for. */
const Example = ({ card }: { card: LandingAudienceCard }): ReactElement => (
  <article className={styles.example}>
    {card.sample ? <Render sample={card.sample} /> : null}
    <h3>{card.title}</h3>
    <p>{card.text}</p>
    <div className={styles.exchange}>
      <p className={styles.asked}>{card.userMessage}</p>
      <p className={styles.replied}>
        <Emphasis text={card.aiReply} />
      </p>
    </div>
  </article>
);

export const Examples = ({
  landing,
}: {
  landing: ModelLanding;
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="audience"
  >
    <h2 className={shared.heading}>
      {modelLandingContent.audienceTitle(landing.name)}
    </h2>
    <p className={shared.lead}>{sectionCopy[landing.kind].audienceSub}</p>
    <div className={styles.examples}>
      {landing.audience.map((card) => (
        <Example card={card} key={card.title} />
      ))}
    </div>
  </section>
);
