import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { getModelLandingByModelId } from "@/lib/marketing/model-landings";
import type { CatalogModel } from "@/lib/marketing/models-catalog";
import { MediaView } from "./media-view";
import styles from "./showcase.module.css";

/** The mosaic of the design has six places. */
const SHOWCASE_SIZE = 6;
const SHOWCASE_SIZES = "(min-width: 761px) 460px, 100vw";

/** Renders of a section's models, each leading to its landing. */
export const Showcase = ({
  models,
}: {
  models: readonly CatalogModel[];
}): ReactElement | null => {
  const items = models
    .flatMap((model) => {
      const landing = getModelLandingByModelId(model.modelId);
      const sample =
        landing && landing.kind !== "text"
          ? landing.heroMedia.sample
          : undefined;

      return landing && sample ? [{ model, landing, sample }] : [];
    })
    .slice(0, SHOWCASE_SIZE);

  if (items.length < SHOWCASE_SIZE) {
    return null;
  }

  return (
    <ul className={`${shared.wrap} ${styles.mosaic}`}>
      {items.map(({ model, landing, sample }) => (
        <li key={model.modelId}>
          <Link href={`/models/${landing.slug}`} prefetch={false}>
            <MediaView sample={sample} sizes={SHOWCASE_SIZES} />
            <span>{model.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
};
