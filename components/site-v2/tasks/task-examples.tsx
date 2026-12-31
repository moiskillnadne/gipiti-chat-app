import Link from "next/link";
import type { CSSProperties, ReactElement } from "react";

import cards from "@/components/site-v2/models/landing/landing.module.css";
import shared from "@/components/site-v2/shared.module.css";
import type {
  TaskLanding,
  TaskPair,
  TaskRequest,
  TaskSample,
} from "@/lib/marketing/task-landings/types";

import { Frame, PairView } from "./task-media";
import styles from "./tasks.module.css";

const PAIR_SIZES = "(min-width: 1001px) 330px, 50vw";
const RESULT_SIZES = "(min-width: 1001px) 340px, 100vw";

const ModelLink = ({ sample }: { sample: TaskSample }): ReactElement => (
  <Link className={shared.textLink} href={sample.modelHref} prefetch={false}>
    {sample.modelName}
  </Link>
);

/**
 * One shape for the stages of a row, so that the requests line up: that of the
 * tallest render, and no taller than a square.
 */
const toStageRatio = (results: readonly TaskSample[]): number =>
  Math.max(
    1,
    Math.min(...results.map(({ sample }) => sample.width / sample.height))
  );

const PairExample = ({ pair }: { pair: TaskPair }): ReactElement => (
  <article className={styles.pairCard}>
    <div>
      <h3>{pair.title}</h3>
      <p className={styles.request}>{pair.result.prompt}</p>
      <ModelLink sample={pair.result} />
    </div>
    <PairView pair={pair} sizes={PAIR_SIZES} />
  </article>
);

const ResultExample = ({ result }: { result: TaskSample }): ReactElement => (
  <article className={`${cards.example} ${styles.resultCard}`}>
    <div className={styles.stage}>
      <Frame sample={result.sample} sizes={RESULT_SIZES} />
    </div>
    <p className={styles.request}>{result.prompt}</p>
    <ModelLink sample={result} />
  </article>
);

const RequestExample = ({
  request,
}: {
  request: TaskRequest;
}): ReactElement => (
  <article className={cards.example}>
    <h3>{request.title}</h3>
    <p>{request.text}</p>
    <div className={cards.exchange}>
      <p className={cards.asked}>{request.prompt}</p>
    </div>
  </article>
);

export const TaskExamples = ({
  landing: { examples },
}: {
  landing: TaskLanding;
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="audience"
  >
    <h2 className={shared.heading}>{examples.title}</h2>
    <p className={shared.lead}>{examples.lead}</p>
    {examples.pairs.length > 0 ? (
      <div className={styles.pairs}>
        {examples.pairs.map((pair) => (
          <PairExample key={pair.title} pair={pair} />
        ))}
      </div>
    ) : null}
    {examples.results.length > 0 ? (
      <div
        className={cards.examples}
        style={
          {
            "--stage-ratio": toStageRatio(examples.results),
          } as CSSProperties
        }
      >
        {examples.results.map((result) => (
          <ResultExample key={result.sample.src} result={result} />
        ))}
      </div>
    ) : null}
    {examples.requests.length > 0 ? (
      <div className={cards.examples}>
        {examples.requests.map((request) => (
          <RequestExample key={request.title} request={request} />
        ))}
      </div>
    ) : null}
  </section>
);
