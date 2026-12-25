import { countWrappedLines, lineHeightInches, splitLongText } from "./fit-text";

export const MAX_TABLE_ROWS_PER_SLIDE = 12;
/** Inner margin of a table cell, in inches, on each side. */
export const TABLE_CELL_MARGIN = 0.08;

/** Column widths follow the longest cell, within these character counts. */
const MIN_COLUMN_WEIGHT = 8;
const MAX_COLUMN_WEIGHT = 40;

export type TablePages = { columnWidths: number[]; pages: string[][][] };

type TableInput = {
  header: string[];
  rows: string[][];
  width: number;
  height: number;
  fontSize: number;
};

const toColumnWidths = (rows: string[][], width: number): number[] => {
  const weights = rows[0].map((_, column) => {
    const longest = Math.max(...rows.map((row) => row[column].length));
    return Math.min(MAX_COLUMN_WEIGHT, Math.max(MIN_COLUMN_WEIGHT, longest));
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => (width * weight) / total);
};

const rowHeight = (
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
  if (rowHeight(row, columnWidths, fontSize) <= height) {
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
}: TableInput): TablePages => {
  const paddedRows = rows.map((row) =>
    header.map((_, column) => row[column] ?? "")
  );
  const columnWidths = toColumnWidths([header, ...paddedRows], width);
  const bodyHeight = height - rowHeight(header, columnWidths, fontSize);

  const pages: string[][][] = [];
  let page: string[][] = [];
  let usedHeight = 0;
  for (const row of paddedRows.flatMap((entry) =>
    splitTallRow(entry, columnWidths, fontSize, bodyHeight)
  )) {
    const next = rowHeight(row, columnWidths, fontSize);
    const isFull =
      page.length === MAX_TABLE_ROWS_PER_SLIDE ||
      usedHeight + next > bodyHeight;
    if (page.length > 0 && isFull) {
      pages.push(page);
      page = [];
      usedHeight = 0;
    }
    page.push(row);
    usedHeight += next;
  }
  pages.push(page);
  return { columnWidths, pages };
};
