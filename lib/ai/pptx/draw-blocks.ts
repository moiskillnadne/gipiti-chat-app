// Tables and charts, drawn alike with a theme of ours and with a template's.

import type PptxGenJS from "pptxgenjs";

import type { DocumentImage } from "../document-images";
import { TABLE_CELL_MARGIN } from "./fit-table";
import type { Alignment, ChartBlock, Rect, TableBlock } from "./plan-context";
import type { PagePalette } from "./resolve-style";

/** Colours are RRGGBB or the name of a theme colour. */
export type TableLook = {
  palette: Pick<
    PagePalette,
    "text" | "tableHeaderFill" | "tableHeaderText" | "line"
  >;
  font: string;
  align?: Alignment;
};

export type ChartLook = {
  palette: Pick<PagePalette, "text" | "muted" | "line" | "chartColors">;
  font: string;
};

export const addTable = (
  slide: PptxGenJS.Slide,
  table: TableBlock,
  { palette, font, align }: TableLook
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

export const addChart = (
  slide: PptxGenJS.Slide,
  chart: ChartBlock,
  { palette, font }: ChartLook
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
export const contain = ({ width, height }: DocumentImage, box: Rect): Rect => {
  const scale = Math.min(box.w / width, box.h / height);
  const w = width * scale;
  const h = height * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
};
