import type { ReactElement } from "react";

import type {
  LandingMediaAspect,
  MediaModelLanding,
} from "@/lib/marketing/model-landings/types";

import { Emphasis } from "../emphasis";
import { MediaView } from "../media-view";
import styles from "./hero.module.css";

const HERO_SIZES = "(min-width: 1001px) 600px, 100vw";

/** The sample's own proportions; a portrait is capped so it does not tower. */
const aspectClasses: Record<LandingMediaAspect, string> = {
  "16:9": styles.wide,
  "3:2": styles.photo,
  "1:1": styles.square,
  "3:4": styles.portrait,
  "9:16": styles.tall,
};

export const HeroMedia = ({
  landing,
}: {
  landing: MediaModelLanding;
}): ReactElement => {
  const { sample, aspect, aiIntro, resultCaption, resultMeta } =
    landing.heroMedia;

  return (
    <figure className={styles.media}>
      <p className={styles.intro}>
        <Emphasis text={aiIntro} />
      </p>
      <div className={`${styles.frame} ${aspectClasses[aspect]}`}>
        {sample ? (
          <MediaView isPriority sample={sample} sizes={HERO_SIZES} />
        ) : (
          <p className={styles.scene}>{resultCaption}</p>
        )}
      </div>
      <figcaption>
        {sample ? <span>{resultCaption}</span> : null}
        <span>{resultMeta}</span>
      </figcaption>
    </figure>
  );
};
