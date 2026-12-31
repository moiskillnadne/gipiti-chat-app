import Image from "next/image";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import shared from "@/components/site-v2/shared.module.css";
import type { LandingModelChip } from "@/lib/marketing/model-landings/types";
import { modelLandingContent } from "@/lib/marketing/models-page-content";

import { findSampleByHref } from "../landing-sample";
import styles from "./landing.module.css";

const Other = ({
  chip,
  hasPictures,
  blankIcon,
}: {
  chip: LandingModelChip;
  /** Some rows of the list have one, so the others keep its place. */
  hasPictures: boolean;
  blankIcon?: ReactNode;
}): ReactElement => {
  // A video's `src` is its poster, so a still is shown for every kind.
  const sample = findSampleByHref(chip.href);

  return (
    <li>
      <Link href={chip.href} prefetch={false}>
        {sample ? (
          <Image alt="" height={58} sizes="92px" src={sample.src} width={92} />
        ) : null}
        {hasPictures && !sample ? (
          <span aria-hidden="true" className={styles.blank}>
            {blankIcon}
          </span>
        ) : null}
        <span>
          <b>{chip.name}</b>
          <small>{chip.tag}</small>
        </span>
      </Link>
    </li>
  );
};

export const OtherModels = ({
  chips,
  title = modelLandingContent.otherTitle,
  lead = modelLandingContent.otherSub,
  catalogLink,
  blankIcon,
}: {
  chips: readonly LandingModelChip[];
  /** A page that is not a model's names the list itself. */
  title?: string;
  lead?: string;
  catalogLink?: { label: string; href: string };
  /** Drawn in the place of a picture that a model has none of. */
  blankIcon?: ReactNode;
}): ReactElement => {
  const hasPictures = chips.some((chip) => findSampleByHref(chip.href));

  return (
    <section
      className={`${shared.wrap} ${shared.section}`}
      data-section="related"
    >
      <h2 className={shared.heading}>{title}</h2>
      <p className={shared.lead}>{lead}</p>
      <ul className={styles.others}>
        {chips.map((chip) => (
          <Other
            blankIcon={blankIcon}
            chip={chip}
            hasPictures={hasPictures}
            key={chip.name}
          />
        ))}
      </ul>
      {catalogLink ? (
        <Link
          className={shared.textLink}
          href={catalogLink.href}
          prefetch={false}
        >
          {catalogLink.label}
        </Link>
      ) : null}
    </section>
  );
};
