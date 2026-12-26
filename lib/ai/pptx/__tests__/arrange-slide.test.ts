import { describe, expect, it } from "vitest";

import { arrangeSlide } from "../arrange-slide";
import { findDeckProblems } from "../deck-checks";
import type { DeckSlide } from "../deck-schema";
import { planPages } from "../plan-pages";

const layoutsOf = (slide: DeckSlide): string[] =>
  arrangeSlide(slide).map((part) => part.layout);

const table = { tableHeader: ["a"], tableRows: [["1"]] };
const chart = {
  chartType: "bar" as const,
  chartLabels: ["A"],
  chartSeries: [{ name: "s", values: [1] }],
};

describe("arrangeSlide", () => {
  it.each<[string, DeckSlide, string[]]>([
    [
      "bullets on a section slide",
      { layout: "section", title: "T", bullets: ["x"] },
      ["bullets"],
    ],
    [
      "bullets on a section slide with a subtitle",
      { layout: "section", title: "T", subtitle: "s", bullets: ["x"] },
      ["section", "bullets"],
    ],
    [
      "bullets on a title slide",
      { layout: "title", title: "T", bullets: ["x"] },
      ["title", "bullets"],
    ],
    [
      "bullets on a table slide",
      { layout: "table", title: "T", ...table, bullets: ["x"] },
      ["table", "bullets"],
    ],
    [
      "bullets on a chart slide",
      { layout: "chart", title: "T", ...chart, bullets: ["x"] },
      ["chart", "bullets"],
    ],
    [
      "bullets on an image slide",
      { layout: "image", title: "T", imageUrl: "u", bullets: ["x"] },
      ["image", "bullets"],
    ],
    [
      "a table on a bullets slide with bullets",
      { layout: "bullets", title: "T", bullets: ["x"], ...table },
      ["bullets", "table"],
    ],
    [
      "a table on an empty bullets slide",
      { layout: "bullets", title: "T", ...table },
      ["table"],
    ],
    [
      "a bullets slide with nothing on it",
      { layout: "bullets", title: "T" },
      ["section"],
    ],
    [
      "columns with only their titles",
      { layout: "two_columns", title: "T", leftTitle: "a" },
      ["two_columns"],
    ],
  ])("shows %s", (_name, slide, layouts) => {
    expect(layoutsOf(slide)).toEqual(layouts);
    expect(findDeckProblems({ title: "D", slides: [slide] })).toEqual([]);
  });

  it("gives the notes to the first slide only and keeps the title", () => {
    const pages = planPages({
      title: "D",
      slides: [
        {
          layout: "title",
          title: "T",
          bullets: ["x"],
          notes: "n",
          ...table,
        },
      ],
    });

    expect(pages.map((page) => page.notes)).toEqual([
      "n",
      undefined,
      undefined,
    ]);
    expect(pages.map((page) => page.title.text)).toEqual(["T", "T", "T"]);
    expect(pages.map((page) => page.slideIndex)).toEqual([0, 0, 0]);
  });

  it("puts the caption on the content it belongs to", () => {
    const parts = arrangeSlide({
      layout: "bullets",
      title: "T",
      bullets: ["x"],
      caption: "source",
      ...table,
    });

    expect(parts.map((part) => part.caption)).toEqual([undefined, "source"]);
  });

  it("pads the header to a longer row", () => {
    const [part] = arrangeSlide({
      layout: "table",
      title: "T",
      tableHeader: ["a"],
      tableRows: [
        ["1", "2", "3"],
        ["4", ""],
      ],
    });

    expect(part.tableHeader).toEqual(["a", "", ""]);
    expect(part.tableRows).toEqual([["1", "2", "3"], ["4"]]);
  });
});
