/**
 * Turns the model's slides into the pages of the file: where each block sits,
 * its font size, and how long content continues on further slides. Pure; the
 * drawing is in `create-pptx-buffer.ts`.
 */

import type { ChartSeries, ChartType, Deck, DeckSlide } from "./deck-schema";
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
  fontSize: number;
};

export type ChartBlock = {
  type: ChartType;
  labels: string[];
  series: ChartSeries[];
  rect: Rect;
};

export type ImageBlock = { url: string; altText: string; rect: Rect };

export type SlidePage = {
  kind: "cover" | "content";
  title: TextBlock;
  /** Subtitle, column titles and captions. */
  texts: (TextBlock & { isMuted: boolean })[];
  lists: ListBlock[];
  table?: TableBlock;
  chart?: ChartBlock;
  image?: ImageBlock;
  notes?: string;
};

export const BULLET_INDENT_POINTS = 22;
export const TABLE_FONT_SIZE = 14;

const LEFT = 0.7;
const WIDTH = 11.93;
const BODY_TOP = 1.85;
const BODY_BOTTOM = 6.8;
const COLUMN_WIDTH = 5.75;
const COLUMN_TITLE_HEIGHT = 0.6;
const CAPTION_HEIGHT = 0.6;
const BULLET_INDENT_INCHES = BULLET_INDENT_POINTS / 72;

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

const contentPage = (slide: DeckSlide): SlidePage => ({
  kind: "content",
  title: toTextBlock(slide.title, TITLE_RECT, CONTENT_TITLE_FONT),
  texts: [],
  lists: [],
});

const planCover = (slide: DeckSlide): SlidePage[] => [
  {
    kind: "cover",
    title: toTextBlock(slide.title, COVER_TITLE_RECT, COVER_TITLE_FONT),
    texts: slide.subtitle
      ? [
          {
            ...toTextBlock(slide.subtitle, SUBTITLE_RECT, SUBTITLE_FONT),
            isMuted: true,
          },
        ]
      : [],
    lists: [],
  },
];

const planBullets = (slide: DeckSlide): SlidePage[] => {
  const rect = bodyRect(BODY_TOP, BODY_BOTTOM);
  const { fontSize, pages } = fitBullets(
    slide.bullets ?? [],
    listBox(rect),
    BODY_FONT
  );
  return pages.map((items) => ({
    ...contentPage(slide),
    lists: items.length > 0 ? [{ items, rect, fontSize }] : [],
  }));
};

const planColumns = (slide: DeckSlide): SlidePage[] => {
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
    [slide.leftBullets ?? [], slide.rightBullets ?? []],
    listBox(rects[0]),
    BODY_FONT
  );
  const texts = headings.flatMap((heading, column) =>
    heading
      ? [
          {
            ...toTextBlock(
              heading,
              { ...rects[column], y: BODY_TOP, h: COLUMN_TITLE_HEIGHT - 0.1 },
              COLUMN_TITLE_FONT
            ),
            isMuted: false,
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
const withCaption = (slide: DeckSlide): { rect: Rect; page: SlidePage } => {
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
      isMuted: true,
    },
  ];
  return { rect, page };
};

const planTable = (slide: DeckSlide): SlidePage[] => {
  const { rect, page } = withCaption(slide);
  const header = slide.tableHeader ?? [];
  const { columnWidths, pages } = paginateTable({
    header,
    rows: slide.tableRows ?? [],
    width: rect.w,
    height: rect.h,
    fontSize: TABLE_FONT_SIZE,
  });
  return pages.map((rows) => ({
    ...page,
    table: {
      header,
      rows,
      rect,
      columnWidths,
      fontSize: TABLE_FONT_SIZE,
    },
  }));
};

const planChart = (slide: DeckSlide): SlidePage[] => {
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

const planImage = (slide: DeckSlide): SlidePage[] => {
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

const PLANNERS: Record<DeckSlide["layout"], (slide: DeckSlide) => SlidePage[]> =
  {
    title: planCover,
    section: planCover,
    bullets: planBullets,
    two_columns: planColumns,
    table: planTable,
    chart: planChart,
    image: planImage,
  };

/** Notes belong to the first page of a slide that continues. */
export const planPages = ({ slides }: Deck): SlidePage[] =>
  slides.flatMap((slide) =>
    PLANNERS[slide.layout](slide).map((page, index) =>
      index === 0 && slide.notes ? { ...page, notes: slide.notes } : page
    )
  );
