import {
  countWrappedLines,
  type FontRange,
  hasBrokenWord,
  lineHeightInches,
  splitLongText,
  widthInEm,
} from "./fit-text";

export const MAX_TABLE_ROWS_PER_SLIDE = 12;
/** Inner margin of a table cell, in inches, on each side. */
export const TABLE_CELL_MARGIN = 0.1;
/** A header must leave at least this much room for the rows. */
export const MIN_TABLE_BODY_LINES = 4;

const TABLE_FONT: FontRange = { max: 20, min: 12 };
/** A size the user asked for may be reduced down to this. */
const MIN_REQUESTED_FONT = 10;
const FONT_SIZE_STEP = 2;
/** Column widths follow the longest cell, within these character counts. */
const MIN_COLUMN_WEIGHT = 8;
const MAX_COLUMN_WEIGHT = 40;
/** A column widens for its longest word up to this; a URL may still wrap. */
const MAX_WORD_COLUMN_WIDTH = 2.5;
/** Slack over the estimate, for bold headers and wide digits. */
const WORD_WIDTH_SLACK = 1.15;
const WHITESPACE = /\s+/;

export type TablePages = {
  fontSize: number;
  columnWidths: number[];
  pages: string[][][];
  /** Height of the header row and then of each body row, per page. */
  rowHeights: number[][];
  /** Lines of one row that fit under the header. */
  bodyLines: number;
};

type TableInput = {
  header: string[];
  rows: string[][];
  width: number;
  height: number;
  /** Stops after this many pages plus one. */
  maxPages?: number;
  /** A size asked for, instead of the one chosen here. */
  requestedSize?: number;
  /** How much wider than Arial the font sets text. */
  widthFactor?: number;
};

const longestLine = (cell: string): number =>
  cell.split("\n").reduce((longest, line) => Math.max(longest, line.length), 0);

const longestWordEm = (cell: string): number =>
  cell
    .split(WHITESPACE)
    .reduce((longest, word) => Math.max(longest, widthInEm(word)), 0);

/** The width each column needs so that no word of it breaks. */
const toWordWidths = (rows: string[][], fontSize: number): number[] =>
  rows[0].map((_, column) => {
    const em = rows.reduce(
      (longest, row) => Math.max(longest, longestWordEm(row[column])),
      0
    );
    return (em * WORD_WIDTH_SLACK * fontSize) / 72 + 2 * TABLE_CELL_MARGIN;
  });

/** Share the width by weight, but give no column less than its minimum. */
const shareWidth = (
  weights: number[],
  minimums: number[],
  width: number
): number[] => {
  const required = minimums.reduce((sum, minimum) => sum + minimum, 0);
  if (required >= width) {
    return minimums.map((minimum) => (width * minimum) / required);
  }
  const fixed = new Set<number>();
  for (;;) {
    let remaining = width;
    let freeWeight = 0;
    for (const [column, weight] of weights.entries()) {
      if (fixed.has(column)) {
        remaining -= minimums[column];
      } else {
        freeWeight += weight;
      }
    }
    const widths = weights.map((weight, column) =>
      fixed.has(column) ? minimums[column] : (remaining * weight) / freeWeight
    );
    const narrow = widths.findIndex(
      (columnWidth, column) => columnWidth < minimums[column] - 1e-9
    );
    if (narrow === -1) {
      return widths;
    }
    fixed.add(narrow);
  }
};

const toColumnWidths = (
  rows: string[][],
  width: number,
  wordWidths: number[]
): number[] => {
  const weights = rows[0].map((_, column) => {
    const longest = rows.reduce(
      (length, row) => Math.max(length, longestLine(row[column])),
      0
    );
    return Math.min(MAX_COLUMN_WEIGHT, Math.max(MIN_COLUMN_WEIGHT, longest));
  });
  return shareWidth(
    weights,
    wordWidths.map((wordWidth) => Math.min(MAX_WORD_COLUMN_WIDTH, wordWidth)),
    width
  );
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
  {
    columnWidths,
    fontSize,
    height,
    maxParts,
  }: {
    columnWidths: number[];
    fontSize: number;
    height: number;
    maxParts: number;
  }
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
      fontSize,
      maxParts
    )
  );
  const partCount = Math.max(...cells.map((parts) => parts.length));
  return Array.from({ length: partCount }, (_, index) =>
    cells.map((parts) => parts[index] ?? "")
  );
};

/** The table at one font size; `rows` are already as long as the header. */
const paginateAt = (
  fontSize: number,
  { header, rows, width, height }: TableInput,
  maxPages: number
): TablePages & { isWordSafe: boolean } => {
  const allRows = [header, ...rows];
  const wordWidths = toWordWidths(allRows, fontSize);
  const columnWidths = toColumnWidths(allRows, width, wordWidths);
  const isWordSafe = wordWidths.reduce((sum, value) => sum + value, 0) <= width;
  const headerHeight = estimateRowHeight(header, columnWidths, fontSize);
  const bodyHeight = height - headerHeight;
  const bodyLines = Math.floor(
    (bodyHeight - 2 * TABLE_CELL_MARGIN) / lineHeightInches(fontSize)
  );
  const table = { fontSize, columnWidths, bodyLines, isWordSafe };
  // With no room under the header every row would be cut to single letters.
  if (bodyLines < MIN_TABLE_BODY_LINES) {
    return { ...table, pages: [[]], rowHeights: [[headerHeight]] };
  }

  const pages: string[][][] = [];
  const rowHeights: number[][] = [];
  let page: string[][] = [];
  let heights = [headerHeight];
  let usedHeight = 0;
  for (const row of rows.flatMap((entry) =>
    splitTallRow(entry, {
      columnWidths,
      fontSize,
      height: bodyHeight,
      // A page takes this many rows at most, so a row cut short at this many
      // parts still fills more than `maxPages`. Parts of a cell can be as
      // small as a line, so one part per page would not be enough.
      maxParts: (maxPages + 1) * MAX_TABLE_ROWS_PER_SLIDE,
    })
  )) {
    const next = estimateRowHeight(row, columnWidths, fontSize);
    const isFull =
      page.length === MAX_TABLE_ROWS_PER_SLIDE ||
      usedHeight + next > bodyHeight;
    if (page.length > 0 && isFull) {
      pages.push(page);
      rowHeights.push(heights);
      page = [];
      heights = [headerHeight];
      usedHeight = 0;
      if (pages.length > maxPages) {
        break;
      }
    }
    page.push(row);
    heights.push(next);
    usedHeight += next;
  }
  pages.push(page);
  rowHeights.push(heights);
  return { ...table, pages, rowHeights };
};

/** The asked size, or the nearest one below it that leaves room for rows. */
const paginateRequested = (
  input: TableInput,
  requestedSize: number,
  maxPages: number
): TablePages => {
  for (
    let size = requestedSize;
    size >= MIN_REQUESTED_FONT;
    size -= FONT_SIZE_STEP
  ) {
    const table = paginateAt(size, input, maxPages);
    if (table.bodyLines >= MIN_TABLE_BODY_LINES) {
      return table;
    }
  }
  return paginateAt(MIN_REQUESTED_FONT, input, maxPages);
};

const chooseSize = (input: TableInput): TablePages => {
  const { requestedSize, maxPages = Number.POSITIVE_INFINITY } = input;
  if (requestedSize !== undefined) {
    return paginateRequested(input, requestedSize, maxPages);
  }
  const smallest = paginateAt(TABLE_FONT.min, input, maxPages);
  if (smallest.bodyLines < MIN_TABLE_BODY_LINES) {
    return smallest;
  }
  for (
    let size = TABLE_FONT.max;
    size > TABLE_FONT.min;
    size -= FONT_SIZE_STEP
  ) {
    const larger = paginateAt(size, input, smallest.pages.length);
    if (
      larger.isWordSafe &&
      larger.bodyLines >= MIN_TABLE_BODY_LINES &&
      larger.pages.length <= smallest.pages.length
    ) {
      return larger;
    }
  }
  return smallest;
};

const hasBrokenCell = (
  rows: string[][],
  { columnWidths, fontSize }: TablePages
): boolean =>
  columnWidths.some((columnWidth, column) =>
    hasBrokenWord(
      rows.map((row) => row[column] ?? ""),
      columnWidth - 2 * TABLE_CELL_MARGIN,
      fontSize
    )
  );

/**
 * Split the body rows over slides, each of which repeats the header. The font
 * is the largest that takes no more slides than the smallest one and breaks no
 * word, unless a size was asked for. Short rows are padded to the header's
 * length.
 */
export const paginateTable = (
  input: TableInput
): TablePages & { hasBrokenWords: boolean } => {
  const { header, rows, width, widthFactor = 1 } = input;
  // A wider font fits a table like Arial fits a narrower one.
  const table = chooseSize({
    ...input,
    width: width / widthFactor,
    rows: rows.map((row) => header.map((_, column) => row[column] ?? "")),
  });
  return {
    ...table,
    // Only an asked size breaks words where a smaller one might not.
    hasBrokenWords:
      input.requestedSize !== undefined &&
      hasBrokenCell([header, ...rows], table),
    columnWidths: table.columnWidths.map((value) => value * widthFactor),
  };
};
