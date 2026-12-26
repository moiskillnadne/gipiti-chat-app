import { describe, expect, it } from "vitest";

import {
  estimateRowHeight,
  MAX_TABLE_ROWS_PER_SLIDE,
  paginateTable,
} from "../fit-table";
import {
  countWrappedLines,
  estimateHeight,
  fitBullets,
  fitColumns,
  fitFontSize,
  splitLongText,
} from "../fit-text";

const BOX = { width: 11, height: 4.8 };
const RANGE = { max: 24, min: 16 };
const WHITESPACE = /\s+/g;

const squash = (texts: string[]): string =>
  texts.join("").replace(WHITESPACE, "");

/** Every page's estimated height is within the box. */
const overflowingPages = (
  pages: string[][],
  box: { width: number; height: number },
  fontSize: number
): string[][] =>
  pages.filter(
    (page) => estimateHeight(page, box.width, fontSize) > box.height
  );

const tableHeight = (
  header: string[],
  rows: string[][],
  columnWidths: number[],
  fontSize: number
): number =>
  [header, ...rows].reduce(
    (height, row) => height + estimateRowHeight(row, columnWidths, fontSize),
    0
  );

const sentence = (index: number): string =>
  `Пункт ${index}: выручка выросла на двенадцать процентов благодаря новым клиентам из регионов`;

describe("fitBullets", () => {
  it("keeps short bullets on one page at the largest size", () => {
    const result = fitBullets(["Раз", "Два", "Три"], BOX, RANGE);

    expect(result).toEqual({ fontSize: 24, pages: [["Раз", "Два", "Три"]] });
  });

  it("shrinks before it splits", () => {
    const items = Array.from({ length: 8 }, (_, index) => sentence(index));

    const result = fitBullets(items, BOX, RANGE);

    expect(result.fontSize).toBeLessThan(24);
    expect(result.pages).toHaveLength(1);
  });

  it("continues on further pages without losing any text", () => {
    const items = Array.from({ length: 40 }, (_, index) => sentence(index));

    const result = fitBullets(items, BOX, RANGE);

    expect(result.fontSize).toBe(16);
    expect(result.pages.length).toBeGreaterThan(1);
    expect(result.pages.flat()).toEqual(items);
    expect(overflowingPages(result.pages, BOX, result.fontSize)).toEqual([]);
  });

  it("fits every page when bullets have line breaks", () => {
    const items = Array.from({ length: 20 }, () => "раз\nдва\nтри\nчетыре");

    const { pages, fontSize } = fitBullets(items, BOX, RANGE);

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat()).toEqual(items);
    expect(overflowingPages(pages, BOX, fontSize)).toEqual([]);
  });

  it("stops planning soon after the page limit", () => {
    const items = Array.from({ length: 5000 }, (_, index) => sentence(index));

    expect(fitBullets(items, BOX, RANGE, 3).pages.length).toBeLessThanOrEqual(
      5
    );
  });

  it("splits one huge bullet at word boundaries", () => {
    const item = Array.from({ length: 80 }, (_, index) => sentence(index)).join(
      " "
    );

    const pages = fitBullets([item], BOX, RANGE).pages;

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().join(" ")).toBe(item);
    expect(overflowingPages(pages, BOX, 16)).toEqual([]);
  });

  it("keeps the line breaks of a text it splits", () => {
    const text = Array.from({ length: 60 }, (_, index) => `строка ${index}`);
    text.splice(2, 0, "");

    const chunks = splitLongText(text.join("\n"), BOX, 16);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].startsWith("строка 0\nстрока 1\n\nстрока 2")).toBe(true);
    expect(squash(chunks)).toBe(squash(text));
    expect(
      overflowingPages(
        chunks.map((chunk) => [chunk]),
        BOX,
        16
      )
    ).toEqual([]);
  });

  it("cuts an unbroken word longer than a slide and ends", () => {
    const url = `https://example.com/${"a".repeat(6000)}`;

    const pages = fitBullets([url], BOX, RANGE).pages;

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().join("")).toBe(url);
  });

  it("ends even when the box is lower than one line", () => {
    const chunks = splitLongText(
      "слово".repeat(3),
      { width: 1, height: 0 },
      16
    );

    expect(chunks.join("")).toBe("слово".repeat(3));
  });
});

describe("fitColumns", () => {
  it("continues both columns together", () => {
    const left = Array.from({ length: 30 }, (_, index) => sentence(index));
    const right = ["Коротко"];

    const box = { width: 5, height: 4 };

    const { pages, fontSize } = fitColumns([left, right], box, RANGE);

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flatMap(([column]) => column)).toEqual(left);
    expect(pages.flatMap(([, column]) => column)).toEqual(right);
    expect(overflowingPages(pages.flat(), box, fontSize)).toEqual([]);
  });
});

describe("estimates", () => {
  it("sums the wraps of every hard line", () => {
    expect(countWrappedLines("раз\nдва\n\nтри", 10, 20)).toBe(4);
  });

  it("counts more lines for upper case", () => {
    const text = "слово ".repeat(40).trim();

    expect(countWrappedLines(text.toUpperCase(), 5, 20)).toBeGreaterThan(
      countWrappedLines(text, 5, 20)
    );
  });

  it("gives a long title a smaller size", () => {
    const box = { width: 11.93, height: 1.05 };

    expect(fitFontSize(sentence(1).repeat(2), box, RANGE)).toBeLessThan(
      fitFontSize("Итоги", box, RANGE)
    );
  });
});

describe("paginateTable", () => {
  const table = { width: 11.93, height: 4.95 };

  it("uses a large font for a small table", () => {
    const { fontSize, rowHeights } = paginateTable({
      ...table,
      header: ["Год", "Выручка"],
      rows: [
        ["2025", "10"],
        ["2026", "20"],
        ["2027", "30"],
      ],
    });

    expect(fontSize).toBe(20);
    expect(Math.min(...rowHeights[0])).toBeGreaterThan(0.5);
  });

  it("shrinks the font before it takes another slide", () => {
    const rows = Array.from({ length: 11 }, (_, index) => [`${index}`, "x"]);

    const { fontSize, pages } = paginateTable({
      ...table,
      header: ["a", "b"],
      rows,
    });

    expect(pages).toHaveLength(1);
    expect(fontSize).toBeLessThan(20);
    expect(fontSize).toBeGreaterThanOrEqual(12);
  });

  it("makes every column as wide as its longest word", () => {
    const long = sentence(1).repeat(3);

    const { columnWidths, fontSize, pages } = paginateTable({
      ...table,
      header: ["Год", "Комментарий", "Ещё", "Итог"],
      rows: [["2026", long, long, long]],
    });

    expect(countWrappedLines("2026", columnWidths[0] - 0.2, fontSize)).toBe(1);
    expect(columnWidths[0]).toBeGreaterThan((4 * 0.6 * fontSize) / 72 + 0.2);
    expect(pages).toHaveLength(1);
  });

  it("splits long tables by rows and keeps every row", () => {
    const rows = Array.from({ length: 30 }, (_, index) => [`${index}`, "x"]);

    const { pages } = paginateTable({ ...table, header: ["a", "b"], rows });

    expect(pages.length).toBeGreaterThan(2);
    for (const page of pages) {
      expect(page.length).toBeLessThanOrEqual(MAX_TABLE_ROWS_PER_SLIDE);
    }
    expect(pages.flat()).toEqual(rows);
  });

  it("puts fewer rows on a slide when cells are long", () => {
    const rows = Array.from({ length: 12 }, () => [sentence(1).repeat(3), "x"]);

    const { pages } = paginateTable({ ...table, header: ["a", "b"], rows });

    expect(pages[0].length).toBeLessThan(MAX_TABLE_ROWS_PER_SLIDE);
    expect(pages.flat()).toEqual(rows);
  });

  it.each([
    ["long cells", sentence(1).repeat(3)],
    ["line breaks", "раз\nдва\nтри"],
    ["a cell taller than a slide", "раз\n".repeat(100)],
  ])("fits every slide with %s", (_name, cell) => {
    const header = ["a", "b"];
    const rows = Array.from({ length: 12 }, () => [cell, "x"]);

    const { pages, columnWidths, fontSize } = paginateTable({
      ...table,
      header,
      rows,
    });

    for (const page of pages) {
      expect(
        tableHeight(header, page, columnWidths, fontSize)
      ).toBeLessThanOrEqual(table.height);
    }
    expect(squash(pages.flat().map(([first]) => first))).toBe(
      squash(rows.map(([first]) => first))
    );
  });

  it("reports a header that leaves no room and plans no rows", () => {
    const { pages, bodyLines } = paginateTable({
      ...table,
      header: ["h\n".repeat(40)],
      rows: [["1"]],
    });

    expect(bodyLines).toBeLessThan(4);
    expect(pages).toEqual([[]]);
  });

  it("continues a row taller than a slide without losing text", () => {
    const cell = Array.from({ length: 150 }, (_, index) =>
      sentence(index)
    ).join(" ");

    const { pages } = paginateTable({
      ...table,
      header: ["a", "b"],
      rows: [[cell, "x"]],
    });

    expect(pages.length).toBeGreaterThan(1);
    expect(squash(pages.flat().map(([first]) => first))).toBe(squash([cell]));
  });

  it("pads short rows to the header", () => {
    const { pages, columnWidths } = paginateTable({
      ...table,
      header: ["a", "b", "c"],
      rows: [["1"]],
    });

    expect(pages).toEqual([[["1", "", ""]]]);
    expect(columnWidths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(
      table.width
    );
  });
});
