import { describe, expect, it } from "vitest";

import {
  type DeckSlide,
  deckSchema,
  findDeckProblems,
  MAX_SLIDES,
} from "../deck-schema";

const problemsOf = (slide: DeckSlide): string[] =>
  findDeckProblems({ title: "Deck", slides: [slide] });

const chartSlide: DeckSlide = {
  layout: "chart",
  title: "Chart",
  chartType: "bar",
  chartLabels: ["A", "B"],
  chartSeries: [{ name: "Sales", values: [1, 2] }],
};

describe("deckSchema limits", () => {
  const slide: DeckSlide = { layout: "bullets", title: "Slide" };

  it.each([
    ["no slides", { title: "D", slides: [] }],
    [
      "too many slides",
      { title: "D", slides: new Array(MAX_SLIDES + 1).fill(slide) },
    ],
    [
      "seven table columns",
      {
        title: "D",
        slides: [{ ...slide, tableHeader: new Array(7).fill("h") }],
      },
    ],
    [
      "seven chart series",
      {
        title: "D",
        slides: [
          {
            ...slide,
            chartSeries: new Array(7).fill({ name: "s", values: [1] }),
          },
        ],
      },
    ],
    ["an unknown layout", { title: "D", slides: [{ ...slide, layout: "x" }] }],
  ])("refuses %s", (_name, deck) => {
    expect(deckSchema.safeParse(deck).success).toBe(false);
  });

  it("turns numbers in table cells into text", () => {
    const parsed = deckSchema.parse({
      title: "D",
      slides: [{ ...slide, tableHeader: ["a"], tableRows: [[5]] }],
    });

    expect(parsed.slides[0].tableRows).toEqual([["5"]]);
  });
});

describe("findDeckProblems", () => {
  it.each<[string, DeckSlide]>([
    ["a bullets slide without bullets", { layout: "bullets", title: "T" }],
    [
      "short table rows",
      {
        layout: "table",
        title: "T",
        tableHeader: ["a", "b"],
        tableRows: [["1"]],
      },
    ],
    [
      "empty fields of other layouts",
      { layout: "title", title: "T", bullets: [], imageUrl: "" },
    ],
    ["a correct chart", chartSlide],
  ])("forgives %s", (_name, slide) => {
    expect(problemsOf(slide)).toEqual([]);
  });

  it.each<[string, DeckSlide, string]>([
    [
      "a chart without data",
      { layout: "chart", title: "T", chartType: "bar" },
      "needs chartType, chartLabels and chartSeries",
    ],
    [
      "a value count that differs from the labels",
      { ...chartSlide, chartSeries: [{ name: "Sales", values: [1] }] },
      'series "Sales" has 1 values for 2 labels',
    ],
    [
      "a pie with two series",
      {
        ...chartSlide,
        chartType: "pie",
        chartSeries: [
          { name: "a", values: [1, 2] },
          { name: "b", values: [1, 2] },
        ],
      },
      "exactly one series",
    ],
    [
      "a negative pie value",
      {
        ...chartSlide,
        chartType: "pie",
        chartSeries: [{ name: "a", values: [-1, 2] }],
      },
      "negative",
    ],
    [
      "a table row longer than its header",
      {
        layout: "table",
        title: "T",
        tableHeader: ["a"],
        tableRows: [["1", "2"]],
      },
      "more cells than the 1 header columns",
    ],
    [
      "a table without rows",
      { layout: "table", title: "T", tableHeader: ["a"] },
      "needs tableHeader and tableRows",
    ],
    [
      "an image slide without a URL",
      { layout: "image", title: "T" },
      "needs imageUrl",
    ],
    [
      "bullets on a title slide, which would be lost",
      { layout: "title", title: "T", bullets: ["x"] },
      'move it to a "bullets" slide',
    ],
  ])("reports %s", (_name, slide, message) => {
    const problems = problemsOf(slide);

    expect(problems.join("\n")).toContain(message);
    expect(problems[0]).toContain("Slide 1:");
  });
});
