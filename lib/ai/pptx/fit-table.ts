import { countWrappedLines, lineHeightInches, splitLongText } from "./fit-text";

export const MAX_TABLE_ROWS_PER_SLIDE = 12;
/** Inner margin of a table cell, in inches, on each side. */
export const TABLE_CELL_MARGIN = 0.08;
/** A header must leave at least this much room for the rows. */
export const MIN_TABLE_BODY_LINES = 4;

/** Column widths follow the longest cell, within these character counts. */
const MIN_COLUMN_WEIGHT = 8;
const MAX_COLUMN_WEIGHT = 40;

export type TablePages = {
  columnWidths: number[];
  pages: string[][][];
  /** Lines of one row that fit under the header. */
  bodyLines: number;
};

type TableInput = {
  header: string[];
  rows: string[][];
  width: number;
  height: number;
  fontSize: number;
  /** Stops after this many pages plus one. */
  maxPages?: number;
};

const longestLine = (cell: string): number =>
  cell.split("\n").reduce((longest, line) => Math.max(longest, line.length), 0);

const toColumnWidths = (rows: string[][], width: number): number[] => {
  const weights = rows[0].map((_, column) => {
    const longest = rows.reduce(
      (length, row) => Math.max(length, longestLine(row[column])),
      0
    );
    return Math.min(MAX_COLUMN_WEIGHT, Math.max(MIN_COLUMN_WEIGHT, longest));
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => (width * weight) / total);
};

export const estimateRowHeight = (
  row: string[],
  columnWidths: number[],
  fontSize: number
): number => {
  const lines = row.map((cell, column) =>
    countWrappedLines(
      cell,
      columnWidths[column] - 2 * TABLE_CELL_MARGIN,
      fontSize
    )
  );
  return (
    Math.max(...lines) * lineHeightInches(fontSize) + 2 * TABLE_CELL_MARGIN
  );
};

/** A row taller than a slide goes on as several rows, keeping every word. */
const splitTallRow = (
  row: string[],
  columnWidths: number[],
  fontSize: number,
  height: number
): string[][] => {
  if (estimateRowHeight(row, columnWidths, fontSize) <= height) {
    return [row];
  }
  const cells = row.map((cell, column) =>
    splitLongText(
      cell,
      {
        width: columnWidths[column] - 2 * TABLE_CELL_MARGIN,
        height: height - 2 * TABLE_CELL_MARGIN,
      },
      fontSize
    )
  );
  const partCount = Math.max(...cells.map((parts) => parts.length));
  return Array.from({ length: partCount }, (_, index) =>
    cells.map((parts) => parts[index] ?? "")
  );
};

/**
 * Split the body rows over slides, each of which repeats the header. Short
 * rows are padded to the header's length.
 */
export const paginateTable = ({
  header,
  rows,
  width,
  height,
  fontSize,
  maxPages = Number.POSITIVE_INFINITY,
}: TableInput): TablePages => {
  const paddedRows = rows.map((row) =>
    header.map((_, column) => row[column] ?? "")
  );
  const columnWidths = toColumnWidths([header, ...paddedRows], width);
  const bodyHeight = height - estimateRowHeight(header, columnWidths, fontSize);
  const bodyLines = Math.floor(
    (bodyHeight - 2 * TABLE_CELL_MARGIN) / lineHeightInches(fontSize)
  );
  // With no room under the header every row would be cut to single letters.
  if (bodyLines < MIN_TABLE_BODY_LINES) {
    return { columnWidths, pages: [[]], bodyLines };
  }

  const pages: string[][][] = [];
  let page: string[][] = [];
  let usedHeight = 0;
  for (const row of paddedRows.flatMap((entry) =>
    splitTallRow(entry, columnWidths, fontSize, bodyHeight)
  )) {
    const next = estimateRowHeight(row, columnWidths, fontSize);
    const isFull =
      page.length === MAX_TABLE_ROWS_PER_SLIDE ||
      usedHeight + next > bodyHeight;
    if (page.length > 0 && isFull) {
      pages.push(page);
      page = [];
      usedHeight = 0;
      if (pages.length > maxPages) {
        return { columnWidths, pages, bodyLines };
      }
    }
    page.push(row);
    usedHeight += next;
  }
  pages.push(page);
  return { columnWidths, pages, bodyLines };
};
