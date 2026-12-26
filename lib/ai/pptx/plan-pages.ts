/**
 * Turns the model's slides into the pages of the file: where each block sits,
 * its font size, and how long content continues on further slides. Pure; the
 * drawing is in `create-pptx-buffer.ts`.
 */

import { quoteValue } from "./adjustments";
import { arrangeSlide, isSideAsked } from "./arrange-slide";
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
  estimateHeight,
  type FontRange,
  fitBullets,
  fitColumns,
  fitFontSize,
  hasBrokenWord,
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
  /** Set only for a deck built on a template. */
  design?: PageDesign;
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

export type FontRanges = Record<
  "body" | "title" | "coverTitle" | "subtitle" | "columnTitle" | "caption",
  FontRange
>;

export const DEFAULT_RANGES: FontRanges = {
  body: { max: 24, min: 16 },
  title: { max: 32, min: 18 },
  coverTitle: { max: 44, min: 24 },
  subtitle: { max: 22, min: 14 },
  columnTitle: { max: 20, min: 12 },
  caption: { max: 14, min: 10 },
};

const SMALLEST_FONT = 10;

/** Where the blocks of a slide go and how large their text is by itself. */
export type PageDesign = {
  geometry: Geometry;
  ranges: FontRanges;
  widthFactor: number;
  /** Inner margins of a text box, in inches, both sides together. */
  inset: { w: number; h: number };
  /** The titles show in capitals, which take more room. */
  isTitleCaps: boolean;
};

/** The design of one slide, which a template chooses by what it shows. */
export type DesignFor = (slide: DeckSlide) => PageDesign;

/** What a planner needs besides the slide. */
type Context = PageDesign & {
  maxPages: number;
  hasOwnFont: boolean;
  titleSize?: number;
  textSize?: number;
};

const textBox = (
  rect: Rect,
  { widthFactor, inset }: Context
): { width: number; height: number } => ({
  width: (rect.w - inset.w) / widthFactor,
  height: rect.h - inset.h,
});

const fitText = (
  text: string,
  rect: Rect,
  range: FontRange,
  context: Context
): TextBlock => ({
  text,
  rect,
  fontSize: fitFontSize(text, textBox(rect, context), range),
});

type SizedText = {
  text: string;
  rect: Rect;
  /** The range used when no size was asked for. */
  auto: FontRange;
  requested: number | undefined;
  /** What the note calls this text. */
  name: string;
  isCapitals?: boolean;
};

/** Words are cut in the middle only where an asked size leaves no choice. */
const noteBrokenWords = (
  texts: string[],
  width: number,
  size: number | undefined
): string[] =>
  size !== undefined && hasBrokenWord(texts, width, size)
    ? [describeBrokenWords(size)]
    : [];

const describeBrokenWords = (size: number): string =>
  `at ${size} pt long words are broken across lines.`;

/**
 * A single text that cannot continue on another slide: the asked size, made
 * smaller when it does not fit.
 */
const fitSized = (
  { text, rect, auto, requested, name, isCapitals }: SizedText,
  context: Context
): { block: TextBlock; adjustments: string[] } => {
  const range =
    requested === undefined ? auto : { max: requested, min: SMALLEST_FONT };
  const shown = isCapitals ? text.toUpperCase() : text;
  const block = { ...fitText(shown, rect, range, context), text };
  const reduced =
    requested !== undefined && block.fontSize < requested
      ? [
          `the ${name} does not fit at ${requested} pt, so it is ${block.fontSize} pt.`,
        ]
      : [];
  const broken = noteBrokenWords(
    [shown],
    textBox(rect, context).width,
    requested === undefined ? undefined : block.fontSize
  );
  return { block, adjustments: [...reduced, ...broken] };
};

const listBox = (
  rect: Rect,
  context: Context
): { width: number; height: number } =>
  textBox({ ...rect, w: rect.w - BULLET_INDENT_INCHES }, context);

const listRange = ({ textSize, ranges }: Context): FontRange =>
  textSize === undefined ? ranges.body : { max: textSize, min: textSize };

const addNotes = (
  [first, ...rest]: PlannedPage[],
  notes: string[]
): PlannedPage[] => [
  { ...first, adjustments: [...first.adjustments, ...notes] },
  ...rest,
];

/** Said once, about content whose size was asked for. */
const noteContinued = (
  pages: PlannedPage[],
  size: number | undefined
): PlannedPage[] =>
  size === undefined || pages.length === 1
    ? pages
    : addNotes(pages, [
        `at ${size} pt the content takes more than one slide and continues on the next.`,
      ]);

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
      auto: context.ranges.title,
      requested: context.titleSize,
      name: "title",
      isCapitals: context.isTitleCaps,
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
      auto: context.ranges.coverTitle,
      requested: context.titleSize,
      name: "title",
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

/** Column titles in the places a template has for them. */
const placeColumnTitles = (
  headings: (string | undefined)[],
  rects: Rect[],
  context: Context
): { texts: PlannedPage["texts"]; offset: number; adjustments: string[] } => {
  const { textSize, ranges } = context;
  const range = {
    max: textSize ?? ranges.columnTitle.max,
    min: Math.min(SMALLEST_FONT, ranges.columnTitle.min),
  };
  const texts = headings.flatMap((heading, column) =>
    heading
      ? [
          {
            ...fitText(heading, rects[column], range, context),
            role: "column title" as const,
          },
        ]
      : []
  );
  const adjustments = texts.flatMap(({ fontSize }) =>
    textSize !== undefined && fontSize < textSize
      ? [
          `the column title does not fit at ${textSize} pt, so it is ${fontSize} pt.`,
        ]
      : []
  );
  return { texts, offset: 0, adjustments };
};

/**
 * Column titles follow the text size, and their row grows with it. With a
 * style set they are made smaller and then the row taller, never refused.
 */
const planColumnTitles = (
  headings: (string | undefined)[],
  rects: Rect[],
  slide: DeckSlide,
  context: Context
): { texts: PlannedPage["texts"]; offset: number; adjustments: string[] } => {
  const { textSize, widthFactor, ranges } = context;
  if (!headings.some(Boolean)) {
    return { texts: [], offset: 0, adjustments: [] };
  }
  const isStyled =
    textSize !== undefined || Boolean(slide.columns) || context.hasOwnFont;
  const baseHeight = COLUMN_TITLE_HEIGHT - 0.1;
  const oneLine =
    textSize === undefined ? 0 : estimateHeight(["x"], baseHeight, textSize);
  const height = Math.max(baseHeight, oneLine);
  const range = {
    max: textSize ?? ranges.columnTitle.max,
    min: isStyled ? SMALLEST_FONT : ranges.columnTitle.min,
  };
  const fitted = headings.flatMap((heading, column) => {
    if (!heading) {
      return [];
    }
    const rect = { ...rects[column], h: height };
    return [fitText(heading, rect, range, context)];
  });
  const needed = fitted.map(({ text, rect, fontSize }) =>
    estimateHeight([text], rect.w / widthFactor, fontSize)
  );
  const rowHeight = isStyled ? Math.max(height, ...needed) : height;
  const adjustments = fitted.flatMap(({ text, rect, fontSize }) => {
    if (textSize === undefined) {
      return [];
    }
    const reduced =
      fontSize < textSize
        ? [
            `the column title does not fit at ${textSize} pt, so it is ${fontSize} pt.`,
          ]
        : [];
    return [
      ...reduced,
      ...noteBrokenWords([text], rect.w / widthFactor, fontSize),
    ];
  });
  return {
    texts: fitted.map((block) => ({
      ...block,
      rect: { ...block.rect, h: rowHeight },
      role: "column title",
    })),
    offset: COLUMN_TITLE_HEIGHT + (rowHeight - baseHeight),
    adjustments,
  };
};

/** The area under the column titles. */
const below = (rect: Rect, offset: number): Rect => ({
  ...rect,
  y: rect.y + offset,
  h: rect.h - offset,
});

/**
 * The template's own two places, within `area`, unless a split was asked for.
 */
const columnsOf = (
  area: Rect,
  slide: DeckSlide,
  { geometry }: Context
): { columns: [Rect, Rect]; titles?: [Rect, Rect] } => {
  const split = readChoice(slide.columns, COLUMN_SPLITS);
  if (split || !geometry.columns) {
    return { columns: splitColumns(area, split) };
  }
  const limit = (rect: Rect): Rect => ({
    ...rect,
    h: Math.min(rect.h, area.y + area.h - rect.y),
  });
  const [left, right] = geometry.columns;
  return {
    columns: [limit(left), limit(right)],
    titles: geometry.columnTitles,
  };
};

const planColumns = (slide: DeckSlide, context: Context): PlannedPage[] => {
  const { columns, titles } = columnsOf(context.geometry.body, slide, context);
  const headingTexts = [slide.leftTitle, slide.rightTitle];
  const headings =
    titles && headingTexts.some(Boolean)
      ? placeColumnTitles(headingTexts, titles, context)
      : planColumnTitles(headingTexts, columns, slide, context);
  const rects = columns.map((rect) => below(rect, headings.offset));
  const lists = [
    toListItems(slide.leftBullets),
    toListItems(slide.rightBullets),
  ];
  // The narrower column decides the size of both.
  const narrow = rects[0].w <= rects[1].w ? rects[0] : rects[1];
  const { fontSize, pages } = fitColumns(
    lists,
    listBox(narrow, context),
    listRange(context),
    context.maxPages
  );
  const broken = lists.flatMap((items, column) =>
    noteBrokenWords(
      items,
      listBox(rects[column], context).width,
      context.textSize
    )
  );
  const page = contentPage(slide, context);
  return addNotes(
    noteContinued(
      pages.map((columnItems, index) => ({
        ...page,
        adjustments: index === 0 ? page.adjustments : [],
        texts: headings.texts,
        lists: columnItems.flatMap((items, column) =>
          items.length > 0 ? [{ items, rect: rects[column], fontSize }] : []
        ),
      })),
      context.textSize
    ),
    [...headings.adjustments, ...new Set(broken)]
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
      ...fitText(slide.caption, captionRect, context.ranges.caption, context),
      role: "caption",
    },
  ];
  return { rect, page };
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
  const { columns, titles } = columnsOf(rect, slide, context);
  const [left, right] = columns;
  const [imageRect, textRect] =
    position === "left" ? [left, right] : [right, left];
  const headings =
    titles && slide.leftTitle
      ? placeColumnTitles(
          [slide.leftTitle],
          [titles[position === "left" ? 1 : 0]],
          context
        )
      : planColumnTitles([slide.leftTitle], [textRect], slide, context);
  const listRect = below(textRect, headings.offset);
  const list = toListItems(slide.bullets);
  const { fontSize, pages } = fitBullets(
    list,
    listBox(listRect, context),
    listRange(context),
    context.maxPages
  );
  return addNotes(
    noteContinued(
      pages.map((items, index) => ({
        ...page,
        adjustments: index === 0 ? page.adjustments : [],
        texts: [...page.texts, ...headings.texts],
        lists: items.length > 0 ? [{ items, rect: listRect, fontSize }] : [],
        ...(index === 0 ? { image: { ...image, rect: imageRect } } : {}),
      })),
      context.textSize
    ),
    [
      ...headings.adjustments,
      ...noteBrokenWords(
        list,
        listBox(listRect, context).width,
        context.textSize
      ),
    ]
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

/** The pages of one slide of the deck. */
/** What every slide of the deck is planned with. */
type DeckContext = {
  /** The design is one for all slides, unless a template chooses it. */
  design: PageDesign | DesignFor;
  hasOwnFont: boolean;
  maxPages: number;
};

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
        inset: { w: 0, h: 0 },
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
