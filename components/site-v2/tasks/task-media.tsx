import { ArrowRight } from "lucide-react";
import type { CSSProperties, ReactElement } from "react";

import { MediaView } from "@/components/site-v2/models/media-view";
import type { LandingMediaSample } from "@/lib/marketing/model-landings/types";
import { taskPageContent } from "@/lib/marketing/task-landings/page-content";
import type { TaskPair } from "@/lib/marketing/task-landings/types";

import styles from "./tasks.module.css";

/** A render in its own proportions, no taller than `--max-height`. */
export const Frame = ({
  sample,
  sizes,
  isPriority,
}: {
  sample: LandingMediaSample;
  sizes: string;
  isPriority?: boolean;
}): ReactElement => (
  <div
    className={styles.frame}
    style={{ "--ratio": sample.width / sample.height } as CSSProperties}
  >
    <MediaView isPriority={isPriority} sample={sample} sizes={sizes} />
  </div>
);

/** The picture one started from, an arrow, and what a model made of it. */
export const PairView = ({
  pair,
  sizes,
  isPriority,
}: {
  pair: TaskPair;
  sizes: string;
  isPriority?: boolean;
}): ReactElement => (
  <div
    className={`${styles.pair} ${
      pair.source.width > pair.source.height ? styles.widePair : ""
    }`}
  >
    <figure>
      <Frame isPriority={isPriority} sample={pair.source} sizes={sizes} />
      <figcaption>{taskPageContent.sourceCaption}</figcaption>
    </figure>
    <ArrowRight aria-hidden="true" className={styles.arrow} size={22} />
    <figure>
      <Frame
        isPriority={isPriority}
        sample={pair.result.sample}
        sizes={sizes}
      />
      <figcaption>{taskPageContent.resultCaption}</figcaption>
    </figure>
  </div>
);
