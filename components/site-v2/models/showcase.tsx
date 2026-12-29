import Link from "next/link";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { getModelLandingByModelId } from "@/lib/marketing/model-landings";
import type { CatalogModel } from "@/lib/marketing/models-catalog";
import { toCoverWidth } from "./cover-sizes";
import { MediaView } from "./media-view";
import styles from "./showcase.module.css";

/** The mosaic of the design has six places. */
const SHOWCASE_SIZE = 6;
/**
 * The six frames at the widest layout and on a phone of 390 px, in px, in the
 * order of the items (`showcase.module.css`).
 */
const WIDE_FRAMES: readonly [width: number, height: number][] = [
  [455, 410],
  [270, 410],
  [365, 305],
  [365, 410],
  [270, 305],
  [455, 305],
];
const PHONE_WIDTH = 390;
const PHONE_FRAMES: readonly [width: number, height: number][] = [
  [358, 212],
  [174, 212],
  [174, 212],
  [174, 212],
  [174, 212],
  [358, 212],
];

const toFrameSizes = (
  position: number,
  sample: { width: number; height: number }
): string => {
  const [wideWidth, wideHeight] = WIDE_FRAMES[position] ?? WIDE_FRAMES[0];
  const [phoneWidth, phoneHeight] = PHONE_FRAMES[position] ?? PHONE_FRAMES[0];
  const wide = toCoverWidth({ width: wideWidth, height: wideHeight }, sample);
  const phone = toCoverWidth(
    { width: phoneWidth, height: phoneHeight },
    sample
  );

  return `(min-width: 761px) ${wide}px, ${Math.ceil((phone / PHONE_WIDTH) * 100)}vw`;
};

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
              isPlayedOnHover
              isPriority={position === 0}
              sample={sample}
              sizes={toFrameSizes(position, sample)}
            />
            <span>{model.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
};
