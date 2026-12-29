import Image from "next/image";
import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import type { LandingModelChip } from "@/lib/marketing/model-landings/types";
import { modelLandingContent } from "@/lib/marketing/models-page-content";

import { findSampleByHref } from "../landing-sample";
import styles from "./landing.module.css";

const Other = ({ chip }: { chip: LandingModelChip }): ReactElement => {
  // A video's `src` is its poster, so a still is shown for every kind.
  const sample = findSampleByHref(chip.href);

  return (
    <li>
      <Link href={chip.href} prefetch={false}>
        {sample ? (
          <Image alt="" height={58} sizes="92px" src={sample.src} width={92} />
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
}: {
  chips: readonly LandingModelChip[];
}): ReactElement => (
  <section className={`${shared.wrap} ${shared.section}`}>
    <h2 className={shared.heading}>{modelLandingContent.otherTitle}</h2>
    <p className={shared.lead}>{modelLandingContent.otherSub}</p>
    <ul className={styles.others}>
      {chips.map((chip) => (
        <Other chip={chip} key={chip.name} />
      ))}
    </ul>
  </section>
);
