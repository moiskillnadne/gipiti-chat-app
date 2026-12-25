import "server-only";

// The only file that knows about pptxgenjs, so the library can be replaced.
import PptxGenJS from "pptxgenjs";

import {
  type DocumentImage,
  type DocumentImageMap,
  loadDocumentImages,
} from "../document-images";
import { type Deck, MAX_OUTPUT_PAGES } from "./deck-schema";
import { TABLE_CELL_MARGIN } from "./fit-table";
import { PARAGRAPH_SPACING } from "./fit-text";
import {
  BULLET_INDENT_POINTS,
  type ChartBlock,
  type ImageBlock,
  type ListBlock,
  planPages,
  type Rect,
  type SlidePage,
  type TableBlock,
  type TextBlock,
} from "./plan-pages";
import { sanitizeDeck, toXmlSafeText } from "./sanitize-text";
import { type Palette, THEMES, type Theme } from "./themes";

/** Ships with Windows, macOS and Google Slides, and covers Cyrillic. */
const FONT = "Arial";
const COVER_MASTER = "GIPITI_COVER";
const CONTENT_MASTER = "GIPITI_CONTENT";

type Slide = PptxGenJS.Slide;

/** No inner margin, so bullet markers line up with the title's left edge. */
const textOptions = (
  rect: Rect,
  fontSize: number,
  color: string
): PptxGenJS.TextPropsOptions => ({
  ...rect,
  fontSize,
  color,
  fontFace: FONT,
  margin: 0,
  wrap: true,
});

const addTitle = (
  slide: Slide,
  { text, rect, fontSize }: TextBlock,
  palette: Palette
): void => {
  slide.addText(text, {
    ...textOptions(rect, fontSize, palette.text),
    bold: true,
    valign: "bottom",
  });
  slide.addShape("rect", {
    x: rect.x,
    y: rect.y + rect.h + 0.14,
    w: 1.1,
    h: 0.07,
    fill: { color: palette.accent },
  });
};

const addList = (
  slide: Slide,
  { items, rect, fontSize }: ListBlock,
  theme: Theme
): void => {
  const paragraphs = items.map((item, index) => ({
    text: item,
    options: {
      bullet: { indent: BULLET_INDENT_POINTS },
      breakLine: index < items.length - 1,
      paraSpaceAfter: Math.round(fontSize * PARAGRAPH_SPACING),
    },
  }));
  slide.addText(paragraphs, {
    ...textOptions(rect, fontSize, theme.text),
    valign: "top",
  });
};

const addTable = (slide: Slide, table: TableBlock, theme: Theme): void => {
  const toRow = (
    cells: string[],
    options: PptxGenJS.TableCellProps
  ): PptxGenJS.TableRow =>
    // The library drops the options of a cell with no text.
    cells.map((text) => ({ text: text || " ", options }));
  const header = toRow(table.header, {
    bold: true,
    color: theme.tableHeaderText,
    fill: { color: theme.tableHeaderFill },
  });
  const body = table.rows.map((row) => toRow(row, { color: theme.text }));
  slide.addTable([header, ...body], {
    x: table.rect.x,
    y: table.rect.y,
    w: table.rect.w,
    colW: table.columnWidths,
    rowH: table.rowHeights,
    fontFace: FONT,
    fontSize: table.fontSize,
    margin: TABLE_CELL_MARGIN,
    valign: "middle",
    border: { type: "solid", pt: 0.75, color: theme.line },
  });
};

const addChart = (slide: Slide, chart: ChartBlock, theme: Theme): void => {
  const isPie = chart.type === "pie";
  const data = chart.series.map(({ name, values }, index) => ({
    // The chart's embedded table needs a name for every column.
    name: name.trim() || String(index + 1),
    labels: chart.labels,
    values,
  }));
  slide.addChart(chart.type, data, {
    ...chart.rect,
    barDir: "col",
    // Several colours on a single series would paint every bar differently.
    chartColors:
      isPie || chart.series.length > 1
        ? theme.chartColors
        : theme.chartColors.slice(0, 1),
    showLegend: isPie || chart.series.length > 1,
    legendPos: isPie ? "r" : "b",
    legendFontFace: FONT,
    legendFontSize: 14,
    legendColor: theme.text,
    catAxisLabelFontFace: FONT,
    catAxisLabelColor: theme.muted,
    catAxisLabelFontSize: 12,
    valAxisLabelFontFace: FONT,
    valAxisLabelColor: theme.muted,
    valAxisLabelFontSize: 12,
    valGridLine: { color: theme.line, size: 0.75 },
    showValue: false,
    showPercent: isPie,
    dataLabelPosition: isPie ? "outEnd" : undefined,
    dataLabelFontFace: FONT,
    dataLabelFontSize: 12,
    dataLabelColor: theme.text,
  });
};

/** The largest size with the image's proportions, centred in the box. */
const contain = ({ width, height }: DocumentImage, box: Rect): Rect => {
  const scale = Math.min(box.w / width, box.h / height);
  const w = width * scale;
  const h = height * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
};

/**
 * Only loaded bytes go to the library, never an address: given a `path` it
 * would download it itself, past the SSRF policy of `loadDocumentImages`.
 * An image that could not be loaded leaves the title and the caption.
 */
const addImage = (
  slide: Slide,
  { url, altText, rect }: ImageBlock,
  images: DocumentImageMap
): void => {
  const image = images.get(url);
  if (!image) {
    return;
  }
  slide.addImage({
    ...contain(image, rect),
    data: `image/${image.format};base64,${image.data.toString("base64")}`,
    altText,
  });
};

const addPage = (
  pptx: PptxGenJS,
  page: SlidePage,
  theme: Theme,
  images: DocumentImageMap
): void => {
  const slide = pptx.addSlide({
    masterName: page.kind === "cover" ? COVER_MASTER : CONTENT_MASTER,
  });
  const palette = page.kind === "cover" ? theme.cover : theme;
  addTitle(slide, page.title, palette);
  for (const block of page.texts) {
    const isHeading = block.role === "column title";
    const color = isHeading ? palette.text : palette.muted;
    slide.addText(block.text, {
      ...textOptions(block.rect, block.fontSize, color),
      bold: isHeading,
      valign: "top",
    });
  }
  for (const list of page.lists) {
    addList(slide, list, theme);
  }
  if (page.table) {
    addTable(slide, page.table, theme);
  }
  if (page.chart) {
    addChart(slide, page.chart, theme);
  }
  if (page.image) {
    addImage(slide, page.image, images);
  }
  if (page.notes) {
    slide.addNotes(page.notes);
  }
};

const defineMasters = (pptx: PptxGenJS, theme: Theme): void => {
  const background = { color: theme.background };
  pptx.defineSlideMaster({
    title: COVER_MASTER,
    background: { color: theme.cover.background },
  });
  pptx.defineSlideMaster({
    title: CONTENT_MASTER,
    background,
    slideNumber: {
      x: 11.93,
      y: 6.95,
      w: 0.7,
      h: 0.35,
      align: "right",
      margin: 0,
      fontFace: FONT,
      fontSize: 11,
      color: theme.muted,
    },
  });
};

export type PptxResult = {
  buffer: Buffer;
  /** Numbers of the slides whose image could not be loaded. */
  missingImageSlides: number[];
};

/**
 * Render a deck to a .pptx with editable text, tables and charts. The deck
 * must have passed `findDeckProblems`.
 */
export const createPptxBuffer = async (deck: Deck): Promise<PptxResult> => {
  const safeDeck = sanitizeDeck(deck);
  const theme = THEMES[safeDeck.theme ?? "light"];
  const pages = planPages(safeDeck);
  if (pages.length > MAX_OUTPUT_PAGES) {
    throw new RangeError("The deck takes too many slides");
  }
  const images = await loadDocumentImages(
    pages.flatMap((page) => (page.image ? [page.image.url] : []))
  );

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = toXmlSafeText(safeDeck.title);
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };
  defineMasters(pptx, theme);
  for (const page of pages) {
    addPage(pptx, page, theme, images);
  }

  const output = await pptx.write({ outputType: "nodebuffer" });
  // `write` is typed as a union of every output type.
  if (!Buffer.isBuffer(output)) {
    throw new TypeError("pptxgenjs did not return a Buffer");
  }
  const missingImageSlides = pages.flatMap((page, index) =>
    page.image && !images.has(page.image.url) ? [index + 1] : []
  );
  return { buffer: output, missingImageSlides };
};
