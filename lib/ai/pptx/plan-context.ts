/**
 * What the planners of a slide share: the types of a planned page, the design
 * it is planned on and how one text is fitted into its place. Pure.
 */

import type {
  ALIGNMENTS,
  ChartSeries,
  ChartType,
  DeckSlide,
} from "./deck-schema";
import {
  DEFAULT_SPACING,
  type FontRange,
  fitFontSize,
  hasBrokenWord,
  type Spacing,
  type TextBox,
} from "./fit-text";
import type { Geometry, Rect } from "./geometry";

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

export type PlannedPage = {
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

export const SMALLEST_FONT = 10;

/** A field a slide puts text in. */
export type FieldName = keyof FontRanges;

/** What, besides its size, decides how much text a field takes. */
export type TextMetrics = {
  /** Inner margins, in inches, both sides together. */
  inset: { w: number; h: number };
  /** What a list's marker takes of the width, in inches. */
  indent: number;
  /** The template shows its text this much smaller than it says. */
  fontScale: number;
  spacing: Spacing;
};

/** Our own text boxes: no margins, and our own paragraph spacing. */
export const DEFAULT_METRICS: TextMetrics = {
  inset: { w: 0, h: 0 },
  indent: BULLET_INDENT_INCHES,
  fontScale: 1,
  spacing: DEFAULT_SPACING,
};

export const DEFAULT_FIELD_METRICS: Record<FieldName, TextMetrics> = {
  body: DEFAULT_METRICS,
  title: DEFAULT_METRICS,
  coverTitle: DEFAULT_METRICS,
  subtitle: DEFAULT_METRICS,
  columnTitle: DEFAULT_METRICS,
  caption: DEFAULT_METRICS,
};

/** Where the blocks of a slide go and how large their text is by itself. */
export type PageDesign = {
  geometry: Geometry;
  ranges: FontRanges;
  widthFactor: number;
  metrics: Record<FieldName, TextMetrics>;
  /** The titles show in capitals, which take more room. */
  isTitleCaps: boolean;
};

/** The design of one slide, which a template chooses by what it shows. */
export type DesignFor = (slide: DeckSlide) => PageDesign;

/** What a planner needs besides the slide. */
export type Context = PageDesign & {
  maxPages: number;
  hasOwnFont: boolean;
  titleSize?: number;
  textSize?: number;
};

const textBox = (
  rect: Rect,
  { widthFactor }: Context,
  { inset, fontScale, spacing }: TextMetrics
): TextBox => ({
  width: (rect.w - inset.w) / (widthFactor * fontScale),
  height: (rect.h - inset.h) / fontScale,
  spacing,
});

export const fitText = (
  field: FieldName,
  { text, rect, range }: { text: string; rect: Rect; range: FontRange },
  context: Context
): TextBlock => ({
  text,
  rect,
  fontSize: fitFontSize(
    text,
    textBox(rect, context, context.metrics[field]),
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
  field: FieldName;
  isCapitals?: boolean;
};

/** Words are cut in the middle only where an asked size leaves no choice. */
export const noteBrokenWords = (
  texts: string[],
  width: number,
  size: number | undefined
): string[] =>
  size !== undefined && hasBrokenWord(texts, width, size)
    ? [describeBrokenWords(size)]
    : [];

export const describeBrokenWords = (size: number): string =>
  `at ${size} pt long words are broken across lines.`;

/**
 * A single text that cannot continue on another slide: the asked size, made
 * smaller when it does not fit.
 */
export const fitSized = (
  { text, rect, auto, requested, name, field, isCapitals }: SizedText,
  context: Context
): { block: TextBlock; adjustments: string[] } => {
  const range =
    requested === undefined ? auto : { max: requested, min: SMALLEST_FONT };
  const shown = isCapitals ? text.toUpperCase() : text;
  const block = {
    ...fitText(field, { text: shown, rect, range }, context),
    text,
  };
  const reduced =
    requested !== undefined && block.fontSize < requested
      ? [
          `the ${name} does not fit at ${requested} pt, so it is ${block.fontSize} pt.`,
        ]
      : [];
  const broken = noteBrokenWords(
    [shown],
    textBox(rect, context, context.metrics[field]).width,
    requested === undefined ? undefined : block.fontSize
  );
  return { block, adjustments: [...reduced, ...broken] };
};

export const listBox = (rect: Rect, context: Context): TextBox => {
  const { body } = context.metrics;
  return textBox({ ...rect, w: rect.w - body.indent }, context, body);
};

export const listRange = ({ textSize, ranges }: Context): FontRange =>
  textSize === undefined ? ranges.body : { max: textSize, min: textSize };

export const addNotes = (
  [first, ...rest]: PlannedPage[],
  notes: string[]
): PlannedPage[] => [
  { ...first, adjustments: [...first.adjustments, ...notes] },
  ...rest,
];

/** Said once, about content whose size was asked for. */
export const noteContinued = (
  pages: PlannedPage[],
  size: number | undefined
): PlannedPage[] =>
  size === undefined || pages.length === 1
    ? pages
    : addNotes(pages, [
        `at ${size} pt the content takes more than one slide and continues on the next.`,
      ]);

/** A line break inside a bullet would start a bullet of its own. */
export const toListItems = (items: string[] = []): string[] =>
  items
    .map((item) => item.replace(LINE_BREAKS, " ").trim())
    .filter((item) => item.length > 0);

export const contentPage = (
  slide: DeckSlide,
  context: Context
): PlannedPage => {
  const { block, adjustments } = fitSized(
    {
      text: slide.title,
      rect: context.geometry.title,
      auto: context.ranges.title,
      requested: context.titleSize,
      name: "title",
      field: "title",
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

/** The caption line under a table, chart or image, and the space above it. */
export const withCaption = (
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
      ...fitText(
        "caption",
        {
          text: slide.caption,
          rect: captionRect,
          range: context.ranges.caption,
        },
        context
      ),
      role: "caption",
    },
  ];
  return { rect, page };
};
