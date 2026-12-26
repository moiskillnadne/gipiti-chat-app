import "server-only";

// The only file that knows about pptxgenjs, so the library can be replaced.
import PptxGenJS from "pptxgenjs";

import {
  type DocumentImage,
  type DocumentImageMap,
  loadDocumentImages,
} from "../document-images";
import { listAdjustments, quoteValue } from "./adjustments";
import { type Deck, MAX_OUTPUT_PAGES } from "./deck-schema";
import { TABLE_CELL_MARGIN } from "./fit-table";
import { PARAGRAPH_SPACING } from "./fit-text";
import { CHECKED_FONT_NAMES, type DeckFont, resolveFont } from "./fonts";
import { DEFAULT_GEOMETRY, type Geometry } from "./geometry";
import {
  type Alignment,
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
import { type PagePalette, resolveStyle } from "./resolve-style";
import { sanitizeDeck, toXmlSafeText } from "./sanitize-text";

const COVER_MASTER = "GIPITI_COVER";
const CONTENT_MASTER = "GIPITI_CONTENT";
const ACCENT_BAR_WIDTH = 1.1;

type Slide = PptxGenJS.Slide;

/** How one page is drawn. */
type Look = { palette: PagePalette; font: string; align?: Alignment };

/** No inner margin, so bullet markers line up with the title's left edge. */
const textOptions = (
  rect: Rect,
  fontSize: number,
  color: string,
  { font, align }: Look
): PptxGenJS.TextPropsOptions => ({
  ...rect,
  fontSize,
  color,
  fontFace: font,
  ...(align ? { align } : {}),
  margin: 0,
  wrap: true,
});

/** The bar under a title stays under the side the title is aligned to. */
const accentBarLeft = (rect: Rect, align: Alignment | undefined): number => {
  const free = rect.w - ACCENT_BAR_WIDTH;
  return rect.x + { left: 0, center: free / 2, right: free }[align ?? "left"];
};

const addTitle = (
  slide: Slide,
  { text, rect, fontSize }: TextBlock,
  look: Look
): void => {
  slide.addText(text, {
    ...textOptions(rect, fontSize, look.palette.title, look),
    bold: true,
    valign: "bottom",
  });
  slide.addShape("rect", {
    x: accentBarLeft(rect, look.align),
    y: rect.y + rect.h + 0.14,
    w: ACCENT_BAR_WIDTH,
    h: 0.07,
    fill: { color: look.palette.accent },
  });
};

const addList = (
  slide: Slide,
  { items, rect, fontSize }: ListBlock,
  look: Look
): void => {
  // Keynote leaves the markers at the left edge when the text is elsewhere.
  const hasMarkers = !look.align || look.align === "left";
  const paragraphs = items.map((item, index) => ({
    text: item,
    options: {
      ...(hasMarkers ? { bullet: { indent: BULLET_INDENT_POINTS } } : {}),
      breakLine: index < items.length - 1,
      paraSpaceAfter: Math.round(fontSize * PARAGRAPH_SPACING),
    },
  }));
  slide.addText(paragraphs, {
    ...textOptions(rect, fontSize, look.palette.text, look),
    valign: "top",
  });
};

const addTable = (
  slide: Slide,
  table: TableBlock,
  { palette, font, align }: Look
): void => {
  const toRow = (
    cells: string[],
    options: PptxGenJS.TableCellProps
  ): PptxGenJS.TableRow =>
    // The library drops the options of a cell with no text.
    cells.map((text) => ({ text: text || " ", options }));
  const header = toRow(table.header, {
    bold: true,
    color: palette.tableHeaderText,
    fill: { color: palette.tableHeaderFill },
  });
  const body = table.rows.map((row) => toRow(row, { color: palette.text }));
  slide.addTable([header, ...body], {
    x: table.rect.x,
    y: table.rect.y,
    w: table.rect.w,
    colW: table.columnWidths,
    rowH: table.rowHeights,
    fontFace: font,
    fontSize: table.fontSize,
    ...(align ? { align } : {}),
    margin: TABLE_CELL_MARGIN,
    valign: "middle",
    border: { type: "solid", pt: 0.75, color: palette.line },
  });
};

const addChart = (
  slide: Slide,
  chart: ChartBlock,
  { palette, font }: Look
): void => {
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
        ? palette.chartColors
        : palette.chartColors.slice(0, 1),
    showLegend: isPie || chart.series.length > 1,
    legendPos: isPie ? "r" : "b",
    legendFontFace: font,
    legendFontSize: 14,
    legendColor: palette.text,
    catAxisLabelFontFace: font,
    catAxisLabelColor: palette.muted,
    catAxisLabelFontSize: 12,
    valAxisLabelFontFace: font,
    valAxisLabelColor: palette.muted,
    valAxisLabelFontSize: 12,
    valGridLine: { color: palette.line, size: 0.75 },
    showValue: false,
    showPercent: isPie,
    dataLabelPosition: isPie ? "outEnd" : undefined,
    dataLabelFontFace: font,
    dataLabelFontSize: 12,
    dataLabelColor: palette.text,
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
  {
    masterName,
    look,
    images,
  }: { masterName: string; look: Look; images: DocumentImageMap }
): void => {
  const slide = pptx.addSlide({ masterName });
  addTitle(slide, page.title, look);
  for (const block of page.texts) {
    const isHeading = block.role === "column title";
    const color = isHeading ? look.palette.text : look.palette.muted;
    slide.addText(block.text, {
      ...textOptions(block.rect, block.fontSize, color, look),
      bold: isHeading,
      valign: "top",
    });
  }
  for (const list of page.lists) {
    addList(slide, list, look);
  }
  if (page.table) {
    addTable(slide, page.table, look);
  }
  if (page.chart) {
    addChart(slide, page.chart, look);
  }
  if (page.image) {
    addImage(slide, page.image, images);
  }
  if (page.notes) {
    slide.addNotes(page.notes);
  }
};

/** What every master is made with. */
type MasterContext = { pptx: PptxGenJS; font: string; geometry: Geometry };

type Master = { kind: SlidePage["kind"]; palette: PagePalette };

/** Pages with the same background and number colour share a master. */
const masterKey = ({ kind, palette }: Master): string =>
  kind === "cover"
    ? `${kind} ${palette.background}`
    : `${kind} ${palette.background} ${palette.muted}`;

const defineMaster = (
  title: string,
  { kind, palette }: Master,
  { pptx, font, geometry }: MasterContext
): void => {
  const { slide, title: titleRect } = geometry;
  pptx.defineSlideMaster({
    title,
    background: { color: palette.background },
    ...(kind === "content"
      ? {
          slideNumber: {
            x: titleRect.x + titleRect.w - 0.7,
            y: slide.h - 0.55,
            w: 0.7,
            h: 0.35,
            align: "right",
            margin: 0,
            fontFace: font,
            fontSize: 11,
            color: palette.muted,
          },
        }
      : {}),
  });
};

/** Defines the masters the pages need and names the one of each page. */
const defineMasters = (
  pages: Master[],
  defaults: Master[],
  context: MasterContext
): string[] => {
  const names = new Map<string, string>();
  // The first cover and content masters exist even for a deck without one.
  for (const fallback of defaults) {
    const master = pages.find((page) => page.kind === fallback.kind);
    const name = fallback.kind === "cover" ? COVER_MASTER : CONTENT_MASTER;
    names.set(masterKey(master ?? fallback), name);
    defineMaster(name, master ?? fallback, context);
  }
  return pages.map((page) => {
    const key = masterKey(page);
    const known = names.get(key);
    if (known) {
      return known;
    }
    const base = page.kind === "cover" ? COVER_MASTER : CONTENT_MASTER;
    const name = `${base}_${names.size}`;
    names.set(key, name);
    defineMaster(name, page, context);
    return name;
  });
};

const describeFont = ({ name, isChecked }: DeckFont): string[] =>
  isChecked
    ? []
    : [
        `The font ${quoteValue(name)} is not one of the checked ones (${CHECKED_FONT_NAMES.join(", ")}): it shows only on computers that have it installed.`,
      ];

export type PptxResult = {
  buffer: Buffer;
  /** Numbers of the slides whose image could not be loaded. */
  missingImageSlides: number[];
  /** What was done differently from what was asked. */
  adjustments: string[];
};

/**
 * Render a deck to a .pptx with editable text, tables and charts. The deck
 * must have passed `findDeckProblems`.
 */
export const createPptxBuffer = async (deck: Deck): Promise<PptxResult> => {
  const safeDeck = sanitizeDeck(deck);
  const font = resolveFont(safeDeck.font);
  const geometry = DEFAULT_GEOMETRY;
  const pages = planPages(safeDeck, new Set(), geometry);
  if (pages.length > MAX_OUTPUT_PAGES) {
    throw new RangeError("The deck takes too many slides");
  }
  const images = await loadDocumentImages(
    pages.flatMap((page) => (page.image ? [page.image.url] : []))
  );

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = toXmlSafeText(safeDeck.title);
  pptx.theme = { headFontFace: font.name, bodyFontFace: font.name };
  const styleOf = (
    kind: SlidePage["kind"],
    slideIndex?: number,
    hasChart?: boolean
  ) =>
    resolveStyle({
      hasChart,
      theme: safeDeck.theme,
      kind,
      deck: safeDeck,
      slide: safeDeck.slides[slideIndex ?? -1] ?? {},
    });
  const styles = pages.map((page) =>
    styleOf(page.kind, page.slideIndex, Boolean(page.chart))
  );
  const masters = defineMasters(
    pages.map(({ kind }, index) => ({ kind, palette: styles[index].palette })),
    [
      { kind: "cover", palette: styleOf("cover").palette },
      { kind: "content", palette: styleOf("content").palette },
    ],
    { pptx, font: font.name, geometry }
  );
  for (const [index, page] of pages.entries()) {
    const look = {
      palette: styles[index].palette,
      font: font.name,
      align: page.align,
    };
    addPage(pptx, page, { masterName: masters[index], look, images });
  }

  const output = await pptx.write({ outputType: "nodebuffer" });
  // `write` is typed as a union of every output type.
  if (!Buffer.isBuffer(output)) {
    throw new TypeError("pptxgenjs did not return a Buffer");
  }
  const missingImageSlides = pages.flatMap((page, index) =>
    page.image && !images.has(page.image.url) ? [index + 1] : []
  );
  const adjustments = listAdjustments(
    describeFont(font),
    pages.map((page, index) => [
      ...styles[index].adjustments,
      ...page.adjustments,
    ])
  );
  return { buffer: output, missingImageSlides, adjustments };
};
