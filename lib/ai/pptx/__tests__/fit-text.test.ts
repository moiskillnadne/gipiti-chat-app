import { describe, expect, it } from "vitest";

import { MAX_TABLE_ROWS_PER_SLIDE, paginateTable } from "../fit-table";
import {
  countWrappedLines,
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
  });

  it("splits one huge bullet at word boundaries", () => {
    const item = Array.from({ length: 80 }, (_, index) => sentence(index)).join(
      " "
    );

    const pages = fitBullets([item], BOX, RANGE).pages;

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().join(" ")).toBe(item);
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

    const { pages } = fitColumns([left, right], { width: 5, height: 4 }, RANGE);

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flatMap(([column]) => column)).toEqual(left);
    expect(pages.flatMap(([, column]) => column)).toEqual(right);
  });
});

describe("estimates", () => {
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
  const table = { width: 11.93, height: 4.95, fontSize: 14 };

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
