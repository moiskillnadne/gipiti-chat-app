/**
 * Turns the model's slides into the pages of the file: where each block sits,
 * its font size, and how long content continues on further slides. Pure; the
 * drawing is in `create-pptx-buffer.ts`.
 */

import { quoteValue } from "./adjustments";
import { arrangeSlide } from "./arrange-slide";
import {
  ALIGNMENTS,
  type ChartSeries,
  type ChartType,
  type Deck,
  type DeckSlide,
  IMAGE_POSITIONS,
  MAX_OUTPUT_PAGES,
} from "./deck-schema";
import { paginateTable } from "./fit-table";
import {
  type FontRange,
  fitBullets,
  fitColumns,
  fitFontSize,
} from "./fit-text";
import { resolveFont } from "./fonts";
import {
  COLUMN_SPLITS,
  DEFAULT_GEOMETRY,
  type Geometry,
  type Rect,
  splitColumns,
} from "./geometry";
import { clampSize, readChoice } from "./user-choices";

export type { Rect } from "./geometry";

export type TextBlock = { text: string; rect: Rect; fontSize: number };

export type ListBlock = { items: string[]; rect: Rect; fontSize: number };

export type TableBlock = {
  header: string[];
  rows: string[][];
  rect: Rect;
  columnWidths: number[];
  /** The header's height and then each row's. */
  rowHeights: number[];
  fontSize: number;
  bodyLines: number;
};

export type ChartBlock = {
  type: ChartType;
  labels: string[];
  series: ChartSeries[];
  rect: Rect;
};

export type ImageBlock = { url: string; altText: string; rect: Rect };

export type TextRole = "subtitle" | "column title" | "caption";

export type Alignment = (typeof ALIGNMENTS)[number];

type PlannedPage = {
  kind: "cover" | "content";
  title: TextBlock;
  /** Subtitle, column titles and captions. */
  texts: (TextBlock & { role: TextRole })[];
  lists: ListBlock[];
  table?: TableBlock;
  chart?: ChartBlock;
  image?: ImageBlock;
  notes?: string;
  /** What this page does differently from what was asked. */
  adjustments: string[];
};

/** A slide of the file, and which slide of the deck it shows. */
export type SlidePage = PlannedPage & {
  slideIndex: number;
  align?: Alignment;
};

export const BULLET_INDENT_POINTS = 22;

const COLUMN_TITLE_HEIGHT = 0.6;
const CAPTION_HEIGHT = 0.6;
const BULLET_INDENT_INCHES = BULLET_INDENT_POINTS / 72;
const LINE_BREAKS = /\s*[\r\n]+\s*/g;

const BODY_FONT: FontRange = { max: 24, min: 16 };
const CONTENT_TITLE_FONT: FontRange = { max: 32, min: 18 };
const COVER_TITLE_FONT: FontRange = { max: 44, min: 24 };
const SUBTITLE_FONT: FontRange = { max: 22, min: 14 };
const COLUMN_TITLE_FONT: FontRange = { max: 20, min: 12 };
const CAPTION_FONT: FontRange = { max: 14, min: 10 };
const SMALLEST_FONT = 10;

/** What a planner needs besides the slide. */
type Context = {
  geometry: Geometry;
  widthFactor: number;
  maxPages: number;
  titleSize?: number;
  textSize?: number;
};

const fitText = (
  text: string,
  rect: Rect,
  range: FontRange,
  { widthFactor }: Context
): TextBlock => ({
  text,
  rect,
  fontSize: fitFontSize(
    text,
    { width: rect.w / widthFactor, height: rect.h },
    range
  ),
});

type SizedText = {
  text: string;
  rect: Rect;
  /** The range used when no size was asked for. */
  auto: FontRange;
  requested: number | undefined;
  /** What the note calls this text. */
  name: string;
};

/**
 * A single text that cannot continue on another slide: the asked size, made
 * smaller when it does not fit.
 */
const fitSized = (
  { text, rect, auto, requested, name }: SizedText,
  context: Context
): { block: TextBlock; adjustments: string[] } => {
  const range =
    requested === undefined ? auto : { max: requested, min: SMALLEST_FONT };
  const block = fitText(text, rect, range, context);
  const isReduced = requested !== undefined && block.fontSize < requested;
  return {
    block,
    adjustments: isReduced
      ? [
          `the ${name} does not fit at ${requested} pt, so it is ${block.fontSize} pt.`,
        ]
      : [],
  };
};

const listBox = (
  rect: Rect,
  { widthFactor }: Context
): { width: number; height: number } => ({
  width: (rect.w - BULLET_INDENT_INCHES) / widthFactor,
  height: rect.h,
});

const listRange = ({ textSize }: Context): FontRange =>
  textSize === undefined ? BODY_FONT : { max: textSize, min: textSize };

/** Said once, on the first page of a list that was asked for at a size. */
const noteContinued = (
  pages: PlannedPage[],
  { textSize }: Context
): PlannedPage[] => {
  if (textSize === undefined || pages.length === 1) {
    return pages;
  }
  const [first, ...rest] = pages;
  const note = `at ${textSize} pt the content takes more than one slide and continues on the next.`;
  return [{ ...first, adjustments: [...first.adjustments, note] }, ...rest];
};

/** A line break inside a bullet would start a bullet of its own. */
const toListItems = (items: string[] = []): string[] =>
  items
    .map((item) => item.replace(LINE_BREAKS, " ").trim())
    .filter((item) => item.length > 0);

const contentPage = (slide: DeckSlide, context: Context): PlannedPage => {
  const { block, adjustments } = fitSized(
    {
      text: slide.title,
      rect: context.geometry.title,
      auto: CONTENT_TITLE_FONT,
      requested: context.titleSize,
      name: "title",
    },
    context
  );
  return {
    kind: "content",
    title: block,
    texts: [],
    lists: [],
    adjustments,
  };
};

const planCover = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const title = fitSized(
    {
      text: slide.title,
      rect: context.geometry.coverTitle,
      auto: COVER_TITLE_FONT,
      requested: context.titleSize,
      name: "title",
    },
    context
  );
  const subtitle = slide.subtitle
    ? fitSized(
        {
          text: slide.subtitle,
          rect: context.geometry.subtitle,
          auto: SUBTITLE_FONT,
          requested: context.textSize,
          name: "subtitle",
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
  const { fontSize, pages } = fitBullets(
    toListItems(slide.bullets),
    listBox(rect, context),
    listRange(context),
    context.maxPages
  );
  const page = contentPage(slide, context);
  return noteContinued(
    pages.map((items, index) => ({
      ...page,
      adjustments: index === 0 ? page.adjustments : [],
      lists: items.length > 0 ? [{ items, rect, fontSize }] : [],
    })),
    context
  );
};

const planColumns = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const headings = [slide.leftTitle, slide.rightTitle];
  const { body } = context.geometry;
  const offset = headings.some(Boolean) ? COLUMN_TITLE_HEIGHT : 0;
  const rects = splitColumns(
    { ...body, y: body.y + offset, h: body.h - offset },
    readChoice(slide.columns, COLUMN_SPLITS)
  );
  // The narrower column decides the size of both.
  const narrow = rects[0].w <= rects[1].w ? rects[0] : rects[1];
  const { fontSize, pages } = fitColumns(
    [toListItems(slide.leftBullets), toListItems(slide.rightBullets)],
    listBox(narrow, context),
    listRange(context),
    context.maxPages
  );
  const headingRange = {
    ...COLUMN_TITLE_FONT,
    max: Math.max(COLUMN_TITLE_FONT.max, context.textSize ?? 0),
  };
  const texts: PlannedPage["texts"] = headings.flatMap((heading, column) =>
    heading
      ? [
          {
            ...fitText(
              heading,
              { ...rects[column], y: body.y, h: COLUMN_TITLE_HEIGHT - 0.1 },
              headingRange,
              context
            ),
            role: "column title" as const,
          },
        ]
      : []
  );
  const page = contentPage(slide, context);
  return noteContinued(
    pages.map((columns, index) => ({
      ...page,
      adjustments: index === 0 ? page.adjustments : [],
      texts,
      lists: columns.flatMap((items, column) =>
        items.length > 0 ? [{ items, rect: rects[column], fontSize }] : []
      ),
    })),
    context
  );
};

/** The caption line under a table, chart or image, and the space above it. */
const withCaption = (
  slide: DeckSlide,
  context: Context
): { rect: Rect; page: PlannedPage } => {
  const page = contentPage(slide, context);
  const { body } = context.geometry;
  if (!slide.caption) {
    return { rect: body, page };
  }
  const rect = { ...body, h: body.h - CAPTION_HEIGHT };
  const captionRect = {
    ...body,
    y: body.y + body.h - CAPTION_HEIGHT + 0.05,
    h: CAPTION_HEIGHT - 0.05,
  };
  page.texts = [
    {
      ...fitText(slide.caption, captionRect, CAPTION_FONT, context),
      role: "caption",
    },
  ];
  return { rect, page };
};

const planTable = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const { rect, page } = withCaption(slide, context);
  const header = slide.tableHeader ?? [];
  const { columnWidths, pages, rowHeights, fontSize, bodyLines } =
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
  return noteContinued(
    pages.map((rows, index) => ({
      ...page,
      adjustments: index === 0 ? [...page.adjustments, ...reduced] : [],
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
    context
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

/**
 * The image fills the area, or takes one side of it; a list then takes the
 * other side and continues on further slides without the image.
 */
const planImage = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const { rect, page } = withCaption(slide, context);
  const position = readChoice(slide.imagePosition, IMAGE_POSITIONS);
  const image = {
    url: slide.imageUrl ?? "",
    altText: slide.caption || slide.title,
    rect,
  };
  if (position !== "left" && position !== "right") {
    return [{ ...page, image }];
  }
  const [left, right] = splitColumns(
    rect,
    readChoice(slide.columns, COLUMN_SPLITS)
  );
  const [imageRect, listRect] =
    position === "left" ? [left, right] : [right, left];
  const { fontSize, pages } = fitBullets(
    toListItems(slide.bullets),
    listBox(listRect, context),
    listRange(context),
    context.maxPages
  );
  return noteContinued(
    pages.map((items, index) => ({
      ...page,
      adjustments: index === 0 ? page.adjustments : [],
      lists: items.length > 0 ? [{ items, rect: listRect, fontSize }] : [],
      ...(index === 0 ? { image: { ...image, rect: imageRect } } : {}),
    })),
    context
  );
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
  const hasImage = pages.some((page) => page.image);
  const hasText = pages.some(
    (page) =>
      page.lists.length > 0 ||
      page.table ||
      page.texts.some((text) => text.role === "subtitle")
  );
  const position = readChoice(slide.imagePosition, IMAGE_POSITIONS);
  const hasColumns =
    arrangeSlide(slide).some((part) => part.layout === "two_columns") ||
    (hasImage && (position === "left" || position === "right"));
  return [
    ...(textSize !== undefined && !hasText
      ? ["textSize changes nothing: there is no list, table or subtitle."]
      : []),
    ...(position && position !== "full" && !hasImage
      ? ["imagePosition changes nothing: there is no image."]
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

/** The pages of one slide of the deck. */
const planSlide = (
  slide: DeckSlide,
  slideIndex: number,
  base: Omit<Context, "titleSize" | "textSize">
): SlidePage[] => {
  const titleSize = clampSize(slide.titleSize, "titleSize");
  const textSize = clampSize(slide.textSize, "textSize");
  const align = readChoice(slide.align, ALIGNMENTS);
  const pages: PlannedPage[] = [];
  for (const part of arrangeSlide(slide)) {
    pages.push(
      ...PLANNERS[part.layout](part, {
        ...base,
        maxPages: base.maxPages - pages.length,
        titleSize: titleSize.size,
        textSize: textSize.size,
      })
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

const planSlides = (
  { slides, font }: Deck,
  skipped: ReadonlySet<number>,
  geometry: Geometry
): SlidePage[] => {
  const { widthFactor } = resolveFont(font);
  const pages: SlidePage[] = [];
  for (const [slideIndex, slide] of slides.entries()) {
    if (skipped.has(slideIndex)) {
      continue;
    }
    pages.push(
      ...planSlide(slide, slideIndex, {
        geometry,
        widthFactor,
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
  geometry: Geometry = DEFAULT_GEOMETRY
): SlidePage[] => {
  const pages = planSlides(deck, skipped, geometry);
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
  return planSlides({ ...deck, slides }, skipped, geometry).map(
    (page, index, all) =>
      sized.has(page.slideIndex) &&
      all[index - 1]?.slideIndex !== page.slideIndex
        ? { ...page, adjustments: [note, ...page.adjustments] }
        : page
  );
};
