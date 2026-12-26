/**
 * Turns the model's slides into the pages of the file: where each block sits,
 * its font size, and how long content continues on further slides. Pure; the
 * drawing is in `create-pptx-buffer.ts`.
 */

import { quoteValue } from "./adjustments";
import { arrangeSlide, isSideAsked } from "./arrange-slide";
import {
  ALIGNMENTS,
  type Deck,
  type DeckSlide,
  IMAGE_POSITIONS,
  MAX_OUTPUT_PAGES,
} from "./deck-schema";
import { paginateTable } from "./fit-table";
import { fitBullets } from "./fit-text";
import { resolveFont } from "./fonts";
import { COLUMN_SPLITS, DEFAULT_GEOMETRY, type Geometry } from "./geometry";
import { planColumns, planImage } from "./plan-columns";
import {
  addNotes,
  type Context,
  contentPage,
  DEFAULT_FIELD_METRICS,
  DEFAULT_RANGES,
  type DesignFor,
  describeBrokenWords,
  fitSized,
  listBox,
  listRange,
  noteBrokenWords,
  noteContinued,
  type PageDesign,
  type PlannedPage,
  type SlidePage,
  toListItems,
  withCaption,
} from "./plan-context";
import { clampSize, readChoice } from "./user-choices";

const planCover = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const title = fitSized(
    {
      text: slide.title,
      rect: context.geometry.coverTitle,
      auto: context.ranges.coverTitle,
      requested: context.titleSize,
      name: "title",
      field: "coverTitle",
      isCapitals: context.isTitleCaps,
    },
    context
  );
  const subtitle = slide.subtitle
    ? fitSized(
        {
          text: slide.subtitle,
          rect: context.geometry.subtitle,
          auto: context.ranges.subtitle,
          requested: context.textSize,
          name: "subtitle",
          field: "subtitle",
        },
        context
      )
    : null;
  return [
    {
      kind: "cover",
      title: title.block,
      texts: subtitle ? [{ ...subtitle.block, role: "subtitle" }] : [],
      lists: [],
      adjustments: [...title.adjustments, ...(subtitle?.adjustments ?? [])],
    },
  ];
};

const planBullets = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const rect = context.geometry.body;
  const list = toListItems(slide.bullets);
  const { fontSize, pages } = fitBullets(
    list,
    listBox(rect, context),
    listRange(context),
    context.maxPages
  );
  const page = contentPage(slide, context);
  return addNotes(
    noteContinued(
      pages.map((items, index) => ({
        ...page,
        adjustments: index === 0 ? page.adjustments : [],
        lists: items.length > 0 ? [{ items, rect, fontSize }] : [],
      })),
      context.textSize
    ),
    noteBrokenWords(list, listBox(rect, context).width, context.textSize)
  );
};

const planTable = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const { rect, page } = withCaption(slide, context);
  const header = slide.tableHeader ?? [];
  const { columnWidths, pages, rowHeights, fontSize, bodyLines, ...fit } =
    paginateTable({
      header,
      rows: slide.tableRows ?? [],
      width: rect.w,
      height: rect.h,
      maxPages: context.maxPages,
      requestedSize: context.textSize,
      widthFactor: context.widthFactor,
    });
  const reduced =
    context.textSize !== undefined && fontSize < context.textSize
      ? [
          `the table does not fit at ${context.textSize} pt, so its text is ${fontSize} pt.`,
        ]
      : [];
  const broken = fit.hasBrokenWords ? [describeBrokenWords(fontSize)] : [];
  return noteContinued(
    pages.map((rows, index) => ({
      ...page,
      adjustments:
        index === 0 ? [...page.adjustments, ...reduced, ...broken] : [],
      table: {
        header,
        rows,
        rect,
        columnWidths,
        rowHeights: rowHeights[index],
        fontSize,
        bodyLines,
      },
    })),
    context.textSize === undefined ? undefined : fontSize
  );
};

const planChart = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const { rect, page } = withCaption(slide, context);
  return [
    {
      ...page,
      chart: {
        type: slide.chartType ?? "bar",
        labels: slide.chartLabels ?? [],
        series: slide.chartSeries ?? [],
        rect,
      },
    },
  ];
};

type Planner = (slide: DeckSlide, context: Context) => PlannedPage[];

const PLANNERS: Record<DeckSlide["layout"], Planner> = {
  title: planCover,
  section: planCover,
  bullets: planBullets,
  two_columns: planColumns,
  table: planTable,
  chart: planChart,
  image: planImage,
};

const describeUnknownChoice = (
  name: string,
  value: string | undefined,
  allowed: readonly string[]
): string[] =>
  value && !readChoice(value, allowed)
    ? [`${name} ${quoteValue(value)} is not supported, so it was ignored.`]
    : [];

/** Style fields of a slide that none of its pages could use. */
const findUnusedStyles = (
  slide: DeckSlide,
  pages: PlannedPage[],
  textSize: number | undefined
): string[] => {
  const parts = arrangeSlide(slide);
  const hasImage = pages.some((page) => page.image);
  const hasText = pages.some(
    (page) => page.lists.length > 0 || page.table || page.texts.some(isBodyText)
  );
  const position = readChoice(slide.imagePosition, IMAGE_POSITIONS);
  const hasColumns = parts.some(
    (part) =>
      part.layout === "two_columns" ||
      (part.layout === "image" && isSideAsked(part))
  );
  // The image was to share a slide, and the other content did not allow it.
  const isImageAlone =
    isSideAsked(slide) &&
    parts.length > 1 &&
    parts.some((part) => part.layout === "image" && !part.bullets);
  return [
    ...(textSize !== undefined && !hasText
      ? ["textSize changes nothing: there is no list, table or subtitle."]
      : []),
    ...(position && position !== "full" && !hasImage
      ? ["imagePosition changes nothing: there is no image."]
      : []),
    ...(isImageAlone
      ? [
          "imagePosition puts an image beside a single list only, so here the image has a slide of its own.",
        ]
      : []),
    ...(readChoice(slide.columns, COLUMN_SPLITS) && !hasColumns
      ? ["columns changes nothing: there are no two columns."]
      : []),
    ...describeUnknownChoice("align", slide.align, ALIGNMENTS),
    ...describeUnknownChoice(
      "imagePosition",
      slide.imagePosition,
      IMAGE_POSITIONS
    ),
    ...describeUnknownChoice("columns", slide.columns, COLUMN_SPLITS),
  ];
};

const isBodyText = ({ role }: PlannedPage["texts"][number]): boolean =>
  role !== "caption";

/** What every slide of the deck is planned with. */
type DeckContext = {
  /** The design is one for all slides, unless a template chooses it. */
  design: PageDesign | DesignFor;
  hasOwnFont: boolean;
  maxPages: number;
};

/** The pages of one slide of the deck. */
const planSlide = (
  slide: DeckSlide,
  slideIndex: number,
  { design, ...base }: DeckContext
): SlidePage[] => {
  const titleSize = clampSize(slide.titleSize, "titleSize");
  const textSize = clampSize(slide.textSize, "textSize");
  const align = readChoice(slide.align, ALIGNMENTS);
  const pages: PlannedPage[] = [];
  for (const part of arrangeSlide(slide)) {
    const chosen = typeof design === "function" ? design(part) : design;
    const planned = PLANNERS[part.layout](part, {
      ...chosen,
      ...base,
      maxPages: base.maxPages - pages.length,
      titleSize: titleSize.size,
      textSize: textSize.size,
    });
    pages.push(
      ...(typeof design === "function"
        ? planned.map((page) => ({ ...page, design: chosen }))
        : planned)
    );
    if (pages.length > base.maxPages) {
      break;
    }
  }
  const slideNotes = [
    ...titleSize.adjustments,
    ...textSize.adjustments,
    ...findUnusedStyles(slide, pages, textSize.size),
  ];
  return pages.map((page, index) => ({
    ...page,
    ...(index === 0
      ? { adjustments: [...slideNotes, ...page.adjustments] }
      : {}),
    ...(index === 0 && slide.notes ? { notes: slide.notes } : {}),
    ...(align ? { align } : {}),
    slideIndex,
  }));
};

const toDesign = (
  design: Geometry | DesignFor,
  font: string | undefined
): PageDesign | DesignFor =>
  typeof design === "function"
    ? design
    : {
        geometry: design,
        ranges: DEFAULT_RANGES,
        widthFactor: resolveFont(font).widthFactor,
        metrics: DEFAULT_FIELD_METRICS,
        isTitleCaps: false,
      };

const planSlides = (
  { slides, font }: Deck,
  skipped: ReadonlySet<number>,
  design: Geometry | DesignFor
): SlidePage[] => {
  const shared = {
    design: toDesign(design, font),
    // A template's font is its own, not one the user asked for.
    hasOwnFont: typeof design !== "function" && Boolean(font),
  };
  const pages: SlidePage[] = [];
  for (const [slideIndex, slide] of slides.entries()) {
    if (skipped.has(slideIndex)) {
      continue;
    }
    pages.push(
      ...planSlide(slide, slideIndex, {
        ...shared,
        maxPages: MAX_OUTPUT_PAGES - pages.length,
      })
    );
    if (pages.length > MAX_OUTPUT_PAGES) {
      break;
    }
  }
  return pages;
};

/**
 * Notes belong to the first page of a slide, however many pages show it.
 * Planning stops once there are more than `MAX_OUTPUT_PAGES` pages. Slides in
 * `skipped` are left out and keep their numbers.
 *
 * Text sizes that would make the deck too long are dropped and reported,
 * rather than refusing the deck.
 */
export const planPages = (
  deck: Deck,
  skipped: ReadonlySet<number> = new Set(),
  design: Geometry | DesignFor = DEFAULT_GEOMETRY
): SlidePage[] => {
  const pages = planSlides(deck, skipped, design);
  const sized = new Set(
    deck.slides.flatMap((slide, index) =>
      // 0 stands for a size that was ignored already.
      slide.textSize ? [index] : []
    )
  );
  if (pages.length <= MAX_OUTPUT_PAGES || sized.size === 0) {
    return pages;
  }
  const slides = deck.slides.map(({ textSize, ...slide }) => slide);
  const note = `textSize was ignored: with it the deck would take more than ${MAX_OUTPUT_PAGES} slides.`;
  return planSlides({ ...deck, slides }, skipped, design).map(
    (page, index, all) =>
      sized.has(page.slideIndex) &&
      all[index - 1]?.slideIndex !== page.slideIndex
        ? { ...page, adjustments: [note, ...page.adjustments] }
        : page
  );
};
