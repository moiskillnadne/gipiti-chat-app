/**
 * A model often puts content on a slide whose layout cannot show it. Instead
 * of refusing the deck (and paying for it twice), the content is shown: on the
 * slide itself when it has nothing else, otherwise on a slide right after it.
 */

import { type DeckSlide, MAX_TABLE_COLUMNS } from "./deck-schema";

/** Layouts that show content of their own, in the order extra slides go. */
const BLOCK_LAYOUTS = [
  "bullets",
  "two_columns",
  "table",
  "chart",
  "image",
] as const;

type BlockLayout = (typeof BLOCK_LAYOUTS)[number];

const CAPTIONED_LAYOUTS = new Set<DeckSlide["layout"]>([
  "table",
  "chart",
  "image",
]);

const hasItems = (items: unknown[] | undefined): boolean =>
  (items?.length ?? 0) > 0;

const HAS_BLOCK: Record<BlockLayout, (slide: DeckSlide) => boolean> = {
  bullets: (slide) => hasItems(slide.bullets),
  two_columns: (slide) =>
    hasItems(slide.leftBullets) || hasItems(slide.rightBullets),
  table: (slide) => hasItems(slide.tableRows),
  chart: (slide) => hasItems(slide.chartSeries),
  image: (slide) => Boolean(slide.imageUrl),
};

/** A list slide with no list and no column titles shows only its title. */
const isBareList = (slide: DeckSlide): boolean =>
  (slide.layout === "bullets" && !HAS_BLOCK.bullets(slide)) ||
  (slide.layout === "two_columns" &&
    !(HAS_BLOCK.two_columns(slide) || slide.leftTitle || slide.rightTitle));

const trimBlankEnd = (cells: string[]): string[] => {
  let length = cells.length;
  while (length > 0 && cells[length - 1].trim() === "") {
    length -= 1;
  }
  return cells.slice(0, length);
};

/** Rows wider than the header get empty header cells, as far as columns go. */
const widenHeader = (slide: DeckSlide): DeckSlide => {
  const { tableHeader = [], tableRows = [] } = slide;
  if (tableHeader.length === 0) {
    return slide;
  }
  const rows = tableRows.map((row) =>
    row.length > tableHeader.length ? trimBlankEnd(row) : row
  );
  const widest = rows.reduce(
    (width, row) => Math.max(width, row.length),
    tableHeader.length
  );
  const added = Math.min(widest, MAX_TABLE_COLUMNS) - tableHeader.length;
  return {
    ...slide,
    tableHeader: [
      ...tableHeader,
      ...new Array<string>(Math.max(0, added)).fill(""),
    ],
    tableRows: rows,
  };
};

/** An image slide or a list slide that shows its image next to its list. */
const isImageBesideList = (slide: DeckSlide): boolean =>
  (slide.layout === "image" || slide.layout === "bullets") &&
  (slide.imagePosition === "left" || slide.imagePosition === "right") &&
  HAS_BLOCK.image(slide) &&
  HAS_BLOCK.bullets(slide);

/**
 * The slides that show one slide of the model, each with a single layout. An
 * image slide that keeps `bullets` shows them beside the image.
 */
export const arrangeSlide = (source: DeckSlide): DeckSlide[] => {
  const isCombined = isImageBesideList(source);
  const slide: DeckSlide = isCombined ? { ...source, layout: "image" } : source;
  const extras = BLOCK_LAYOUTS.filter(
    (layout) =>
      layout !== slide.layout &&
      !(isCombined && layout === "bullets") &&
      HAS_BLOCK[layout](slide)
  );
  // Nothing of its own to show: the first extra content takes its place.
  const isReplaced =
    extras.length > 0 &&
    (isBareList(slide) ||
      (slide.layout === "section" &&
        !slide.subtitle &&
        extras[0] === "bullets"));
  if (extras.length === 0 && isBareList(slide)) {
    return [{ ...slide, layout: "section" }];
  }

  const parts: DeckSlide[] = [
    ...(isReplaced ? [] : [slide]),
    ...extras.map((layout): DeckSlide => ({ ...slide, layout })),
  ];
  const captioned = parts.findIndex((part) =>
    CAPTIONED_LAYOUTS.has(part.layout)
  );
  return parts.map((part, index) => {
    const own = index === captioned ? part : { ...part, caption: undefined };
    if (own.layout === "image" && !isCombined) {
      return { ...own, bullets: undefined };
    }
    return own.layout === "table" ? widenHeader(own) : own;
  });
};
