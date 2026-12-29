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

/** The first model of each vendor comes before anyone's second. */
const takeVaried = <Item extends { model: CatalogModel }>(
  items: readonly Item[],
  count: number
): Item[] => {
  const isFirstOfVendor = (item: Item): boolean =>
    items.find((other) => other.model.provider === item.model.provider) ===
    item;

  return [
    ...items.filter(isFirstOfVendor),
    ...items.filter((item) => !isFirstOfVendor(item)),
  ].slice(0, count);
};

/** Renders of a section's models, each leading to its landing. */
export const Showcase = ({
  models,
}: {
  models: readonly CatalogModel[];
}): ReactElement | null => {
  const rendered = models.flatMap((model) => {
    const landing = getModelLandingByModelId(model.modelId);
    const sample =
      landing && landing.kind !== "text" ? landing.heroMedia.sample : undefined;

    return landing && sample ? [{ model, landing, sample }] : [];
  });
  const items = takeVaried(rendered, SHOWCASE_SIZE);

  if (items.length < SHOWCASE_SIZE) {
    return null;
  }

  return (
    <ul className={`${shared.wrap} ${styles.mosaic}`} data-section="showcase">
      {items.map(({ model, landing, sample }, position) => (
        <li key={model.modelId}>
          <Link href={`/models/${landing.slug}`} prefetch={false}>
            <MediaView
              isPriority={position === 0}
              sample={sample}
              sizes={SHOWCASE_SIZES}
            />
            <span>{model.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
};
