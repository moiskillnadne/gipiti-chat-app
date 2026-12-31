import {
  ChartColumn,
  Columns2,
  List,
  type LucideIcon,
  Presentation,
  StickyNote,
  Table,
} from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import hero from "@/components/site-v2/models/landing/hero.module.css";
import shared from "@/components/site-v2/shared.module.css";
import { landingPricingLink } from "@/lib/marketing/landing-nav-links";
import type {
  TaskHeroMedia,
  TaskLanding,
  TaskSlideKind,
} from "@/lib/marketing/task-landings/types";

import { Frame, PairView } from "./task-media";
import styles from "./tasks.module.css";

const SLIDE_ICONS: Record<TaskSlideKind, LucideIcon> = {
  title: Presentation,
  bullets: List,
  columns: Columns2,
  table: Table,
  chart: ChartColumn,
  notes: StickyNote,
};

const PAIR_SIZES = "(min-width: 1001px) 300px, (min-width: 761px) 50vw, 50vw";
const RESULT_SIZES = "(min-width: 1001px) 620px, 100vw";

const Media = ({ media }: { media: TaskHeroMedia }): ReactElement => {
  if (media.kind === "pair") {
    return (
      <div className={styles.heroPanel}>
        <p className={styles.request}>{media.pair.result.prompt}</p>
        <PairView isPriority pair={media.pair} sizes={PAIR_SIZES} />
        <p className={styles.madeBy}>
          <Link href={media.pair.result.modelHref} prefetch={false}>
            {media.pair.result.modelName}
          </Link>
        </p>
      </div>
    );
  }

  if (media.kind === "result") {
    return (
      <div className={styles.heroPanel}>
        <p className={styles.request}>{media.result.prompt}</p>
        <Frame isPriority sample={media.result.sample} sizes={RESULT_SIZES} />
        <p className={styles.madeBy}>
          <Link href={media.result.modelHref} prefetch={false}>
            {media.result.modelName}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={styles.heroPanel}>
      <p className={styles.panelTitle}>{media.title}</p>
      <ul className={styles.slides}>
        {media.slides.map(({ kind, label }) => {
          const Icon = SLIDE_ICONS[kind];

          return (
            <li key={kind}>
              <Icon aria-hidden="true" size={28} strokeWidth={1.6} />
              {label}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export const TaskHero = ({
  landing,
}: {
  landing: TaskLanding;
}): ReactElement => (
  <section className={`${shared.wrap} ${hero.hero}`} data-section="hero">
    <div className={styles.intro}>
      <h1>{landing.h1}</h1>
      <p className={hero.sub}>{landing.lead}</p>
      <div className={styles.actions}>
        <TrackedLink
          className={`${shared.button} ${shared.accent} ${styles.action}`}
          href="/register"
          placement="task_landing_hero"
          prefetch={false}
        >
          {landing.ctaLabel}
        </TrackedLink>
        <Link
          className={shared.textLink}
          href={landingPricingLink.href}
          prefetch={false}
        >
          {landingPricingLink.label}
        </Link>
      </div>
    </div>
    <Media media={landing.heroMedia} />
  </section>
);
