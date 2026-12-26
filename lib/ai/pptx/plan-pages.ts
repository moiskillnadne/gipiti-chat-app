/**
 * Turns the model's slides into the pages of the file: where each block sits,
 * its font size, and how long content continues on further slides. Pure; the
 * drawing is in `create-pptx-buffer.ts`.
 */

import { arrangeSlide } from "./arrange-slide";
import {
  type ChartSeries,
  type ChartType,
  type Deck,
  type DeckSlide,
  MAX_OUTPUT_PAGES,
} from "./deck-schema";
import { paginateTable } from "./fit-table";
import {
  type FontRange,
  fitBullets,
  fitColumns,
  fitFontSize,
} from "./fit-text";

/** Inches, on the 13.33 x 7.5 wide layout. */
export type Rect = { x: number; y: number; w: number; h: number };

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
};

/** A slide of the file, and which slide of the deck it shows. */
export type SlidePage = PlannedPage & { slideIndex: number };

export const BULLET_INDENT_POINTS = 22;

const LEFT = 0.7;
const WIDTH = 11.93;
const BODY_TOP = 1.85;
const BODY_BOTTOM = 6.8;
const COLUMN_WIDTH = 5.75;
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

const TITLE_RECT: Rect = { x: LEFT, y: 0.4, w: WIDTH, h: 1.05 };
const COVER_TITLE_RECT: Rect = { x: LEFT, y: 1.7, w: WIDTH, h: 2.3 };
const SUBTITLE_RECT: Rect = { x: LEFT, y: 4.5, w: WIDTH, h: 1.9 };

const toTextBlock = (
  text: string,
  rect: Rect,
  range: FontRange
): TextBlock => ({
  text,
  rect,
  fontSize: fitFontSize(text, { width: rect.w, height: rect.h }, range),
});

const bodyRect = (top: number, bottom: number): Rect => ({
  x: LEFT,
  y: top,
  w: WIDTH,
  h: bottom - top,
});

const listBox = (rect: Rect): { width: number; height: number } => ({
  width: rect.w - BULLET_INDENT_INCHES,
  height: rect.h,
});

/** A line break inside a bullet would start a bullet of its own. */
const toListItems = (items: string[] = []): string[] =>
  items
    .map((item) => item.replace(LINE_BREAKS, " ").trim())
    .filter((item) => item.length > 0);

const contentPage = (slide: DeckSlide): PlannedPage => ({
  kind: "content",
  title: toTextBlock(slide.title, TITLE_RECT, CONTENT_TITLE_FONT),
  texts: [],
  lists: [],
});

const planCover = (slide: DeckSlide): PlannedPage[] => [
  {
    kind: "cover",
    title: toTextBlock(slide.title, COVER_TITLE_RECT, COVER_TITLE_FONT),
    texts: slide.subtitle
      ? [
          {
            ...toTextBlock(slide.subtitle, SUBTITLE_RECT, SUBTITLE_FONT),
            role: "subtitle",
          },
        ]
      : [],
    lists: [],
  },
];

const planBullets = (slide: DeckSlide, maxPages: number): PlannedPage[] => {
  const rect = bodyRect(BODY_TOP, BODY_BOTTOM);
  const { fontSize, pages } = fitBullets(
    toListItems(slide.bullets),
    listBox(rect),
    BODY_FONT,
    maxPages
  );
  return pages.map((items) => ({
    ...contentPage(slide),
    lists: items.length > 0 ? [{ items, rect, fontSize }] : [],
  }));
};

const planColumns = (slide: DeckSlide, maxPages: number): PlannedPage[] => {
  const headings = [slide.leftTitle, slide.rightTitle];
  const top = headings.some(Boolean)
    ? BODY_TOP + COLUMN_TITLE_HEIGHT
    : BODY_TOP;
  const rects = [LEFT, LEFT + WIDTH - COLUMN_WIDTH].map((x) => ({
    ...bodyRect(top, BODY_BOTTOM),
    x,
    w: COLUMN_WIDTH,
  }));
  const { fontSize, pages } = fitColumns(
    [toListItems(slide.leftBullets), toListItems(slide.rightBullets)],
    listBox(rects[0]),
    BODY_FONT,
    maxPages
  );
  const texts: PlannedPage["texts"] = headings.flatMap((heading, column) =>
    heading
      ? [
          {
            ...toTextBlock(
              heading,
              { ...rects[column], y: BODY_TOP, h: COLUMN_TITLE_HEIGHT - 0.1 },
              COLUMN_TITLE_FONT
            ),
            role: "column title" as const,
          },
        ]
      : []
  );
  return pages.map((columns) => ({
    ...contentPage(slide),
    texts,
    lists: columns.flatMap((items, column) =>
      items.length > 0 ? [{ items, rect: rects[column], fontSize }] : []
    ),
  }));
};

/** The caption line under a table, chart or image, and the space above it. */
const withCaption = (slide: DeckSlide): { rect: Rect; page: PlannedPage } => {
  const page = contentPage(slide);
  if (!slide.caption) {
    return { rect: bodyRect(BODY_TOP, BODY_BOTTOM), page };
  }
  const rect = bodyRect(BODY_TOP, BODY_BOTTOM - CAPTION_HEIGHT);
  const captionRect = bodyRect(
    BODY_BOTTOM - CAPTION_HEIGHT + 0.05,
    BODY_BOTTOM
  );
  page.texts = [
    {
      ...toTextBlock(slide.caption, captionRect, CAPTION_FONT),
      role: "caption",
    },
  ];
  return { rect, page };
};

const planTable = (slide: DeckSlide, maxPages: number): PlannedPage[] => {
  const { rect, page } = withCaption(slide);
  const header = slide.tableHeader ?? [];
  const { columnWidths, pages, rowHeights, fontSize, bodyLines } =
    paginateTable({
      header,
      rows: slide.tableRows ?? [],
      width: rect.w,
      height: rect.h,
      maxPages,
    });
  return pages.map((rows, index) => ({
    ...page,
    table: {
      header,
      rows,
      rect,
      columnWidths,
      rowHeights: rowHeights[index],
      fontSize,
      bodyLines,
    },
  }));
};

const planChart = (slide: DeckSlide): PlannedPage[] => {
  const { rect, page } = withCaption(slide);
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

const planImage = (slide: DeckSlide): PlannedPage[] => {
  const { rect, page } = withCaption(slide);
  return [
    {
      ...page,
      image: {
        url: slide.imageUrl ?? "",
        altText: slide.caption || slide.title,
        rect,
      },
    },
  ];
};

type Planner = (slide: DeckSlide, maxPages: number) => PlannedPage[];

const PLANNERS: Record<DeckSlide["layout"], Planner> = {
  title: planCover,
  section: planCover,
  bullets: planBullets,
  two_columns: planColumns,
  table: planTable,
  chart: planChart,
  image: planImage,
};

/**
 * Notes belong to the first page of a slide, however many pages show it.
 * Planning stops once there are more than `MAX_OUTPUT_PAGES` pages. Slides in
 * `skipped` are left out and keep their numbers.
 */
export const planPages = (
  { slides }: Deck,
  skipped: ReadonlySet<number> = new Set()
): SlidePage[] => {
  const pages: SlidePage[] = [];
  for (const [slideIndex, slide] of slides.entries()) {
    if (skipped.has(slideIndex)) {
      continue;
    }
    let notes = slide.notes;
    for (const part of arrangeSlide(slide)) {
      const planned = PLANNERS[part.layout](
        part,
        MAX_OUTPUT_PAGES - pages.length
      );
      for (const page of planned) {
        pages.push({ ...page, ...(notes ? { notes } : {}), slideIndex });
        notes = undefined;
      }
      if (pages.length > MAX_OUTPUT_PAGES) {
        return pages;
      }
    }
  }
  return pages;
};
