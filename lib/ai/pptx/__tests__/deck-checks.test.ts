import { asSchema } from "ai";
import { describe, expect, it } from "vitest";

import { findDeckProblems } from "../deck-checks";
import { type DeckSlide, deckSchema, MAX_SLIDES } from "../deck-schema";

const FORBIDDEN_KEYWORDS = /maxItems|minItems|anyOf|oneOf/;
const HOSTILE_TIME_LIMIT_MS = 2000;

const slide: DeckSlide = { layout: "bullets", title: "Slide" };

const chartSlide: DeckSlide = {
  layout: "chart",
  title: "Chart",
  chartType: "bar",
  chartLabels: ["A", "B"],
  chartSeries: [{ name: "Sales", values: [1, 2] }],
};

const problemsOf = (...slides: DeckSlide[]): string[] =>
  findDeckProblems({ title: "Deck", slides });

const words = (count: number): string =>
  Array.from({ length: count }, (_, index) => `слово${index % 10}`).join(" ");

describe("deckSchema", () => {
  it("refuses an unknown layout", () => {
    const deck = { title: "D", slides: [{ ...slide, layout: "x" }] };

    expect(deckSchema.safeParse(deck).success).toBe(false);
  });

  it("sends providers no array bounds and no unions", async () => {
    const schema = JSON.stringify(await asSchema(deckSchema).jsonSchema);

    expect(schema).toContain('"tableRows"');
    expect(schema).toContain('"required":["title","slides"]');
    expect(schema).not.toMatch(FORBIDDEN_KEYWORDS);
  });

  it("repairs nulls and loose types", () => {
    const parsed = deckSchema.parse({
      title: "D",
      theme: null,
      slides: [
        {
          layout: "table",
          title: "T",
          subtitle: null,
          bullets: [null],
          tableHeader: ["a", 2],
          tableRows: [[null, 5], [{ text: "cell" }]],
          chartSeries: [{ name: "s", values: ["1.5", null, 2] }],
        },
      ],
    });

    expect(parsed).toEqual({
      title: "D",
      slides: [
        {
          layout: "table",
          title: "T",
          bullets: [],
          tableHeader: ["a", "2"],
          tableRows: [["", "5"], ["cell"]],
          chartSeries: [{ name: "s", values: [1.5, 2] }],
        },
      ],
    });
  });

  it("leaves text that is not a number for the schema to refuse", () => {
    const deck = {
      title: "D",
      slides: [{ ...slide, chartSeries: [{ name: "s", values: ["много"] }] }],
    };

    expect(deckSchema.safeParse(deck).success).toBe(false);
  });
});

describe("findDeckProblems limits", () => {
  it.each<[string, DeckSlide[], string]>([
    ["no slides", [], `1 to ${MAX_SLIDES} slides`],
    ["31 slides", new Array(31).fill(slide), `1 to ${MAX_SLIDES} slides`],
    [
      "21 images",
      new Array(21).fill({ layout: "image", title: "i", imageUrl: "u" }),
      "at most 20 image slides",
    ],
    [
      "seven columns",
      [
        {
          layout: "table",
          title: "T",
          tableHeader: new Array(7).fill("h"),
          tableRows: [["1"]],
        },
      ],
      "at most 6 columns",
    ],
    [
      "seven series",
      [
        {
          ...chartSlide,
          chartSeries: new Array(7).fill({ name: "s", values: [1, 2] }),
        },
      ],
      "at most 6 series",
    ],
    [
      "nine pie slices",
      [
        {
          ...chartSlide,
          chartType: "pie",
          chartLabels: "abcdefghi".split(""),
          chartSeries: [{ name: "s", values: new Array(9).fill(1) }],
        },
      ],
      "use bar instead",
    ],
    [
      "an empty chart label",
      [{ ...chartSlide, chartLabels: ["A", " "] }],
      "empty labels",
    ],
    [
      "a long title",
      [{ ...slide, title: "a".repeat(151) }],
      "title is longer than 150",
    ],
    [
      "a title of line breaks",
      [{ ...slide, title: "a\n".repeat(20) }],
      "the title does not fit",
    ],
    [
      "a caption of line breaks",
      [{ ...chartSlide, caption: "a\n".repeat(20) }],
      "the caption does not fit",
    ],
    [
      "a header that leaves no room for rows",
      [
        {
          layout: "table",
          title: "T",
          tableHeader: ["h\n".repeat(40)],
          tableRows: [["1"]],
        },
      ],
      "leaves no room for rows",
    ],
    [
      "too many output slides",
      [
        {
          layout: "table",
          title: "T",
          tableHeader: ["h"],
          tableRows: new Array(1000).fill(["1"]),
        },
      ],
      "more than 60 slides",
    ],
  ])("refuses %s", (_name, slides, message) => {
    expect(problemsOf(...slides).join("\n")).toContain(message);
  });

  it.each([
    ["title", 150],
    ["subtitle", 300],
  ])("accepts an upper-case %s at its limit", (field, length) => {
    const text = "ЩЫ ЖЮ ".repeat(60).slice(0, length);

    expect(problemsOf({ layout: "title", title: "T", [field]: text })).toEqual(
      []
    );
  });

  it("accepts upper-case caption and column titles at their limits", () => {
    const text = (length: number): string =>
      "ЩЫ ЖЮ ".repeat(60).slice(0, length);

    expect(
      problemsOf(
        { ...chartSlide, caption: text(200), title: text(150) },
        {
          layout: "two_columns",
          title: "T",
          leftTitle: text(80),
          rightTitle: text(80),
        }
      )
    ).toEqual([]);
  });

  it("accepts a full 30-slide deck with long notes", () => {
    const slides = Array.from(
      { length: 30 },
      (): DeckSlide => ({
        layout: "bullets",
        title: words(8),
        bullets: new Array(6).fill(words(14)),
        notes: words(220),
      })
    );

    expect(problemsOf(...slides)).toEqual([]);
  });

  it.each<[string, DeckSlide]>([
    [
      "a huge header and cell",
      {
        layout: "table",
        title: "T",
        tableHeader: ["h".repeat(1200)],
        tableRows: [["c".repeat(15_000)]],
      },
    ],
    [
      "16,000 one-character rows",
      {
        layout: "table",
        title: "T",
        tableHeader: ["h"],
        tableRows: new Array(16_000).fill(["1"]),
      },
    ],
    [
      "a huge title with 6000 bullets",
      {
        layout: "bullets",
        title: "t".repeat(20_000),
        bullets: new Array(6000).fill("пункт списка"),
      },
    ],
    [
      "a million empty rows",
      {
        layout: "table",
        title: "T",
        tableHeader: ["h"],
        tableRows: new Array(1_000_000).fill([]),
      },
    ],
  ])("refuses %s fast", (_name, hostile) => {
    const startedAt = performance.now();

    const problems = problemsOf(hostile);

    expect(problems.length).toBeGreaterThan(0);
    expect(performance.now() - startedAt).toBeLessThan(HOSTILE_TIME_LIMIT_MS);
  });
});

it("plans a deck that is one huge word fast", () => {
  const startedAt = performance.now();

  problemsOf({
    layout: "bullets",
    title: "T",
    bullets: ["a".repeat(79_000)],
  });

  expect(performance.now() - startedAt).toBeLessThan(HOSTILE_TIME_LIMIT_MS);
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
  ])("forgives %s", (_name, target) => {
    expect(problemsOf(target)).toEqual([]);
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
      "a table without rows",
      { layout: "table", title: "T", tableHeader: ["a"] },
      "needs tableHeader and tableRows",
    ],
    [
      "an image slide without a URL",
      { layout: "image", title: "T" },
      "needs imageUrl",
    ],
  ])("reports %s", (_name, target, message) => {
    const problems = problemsOf(target);

    expect(problems.join("\n")).toContain(message);
    expect(problems[0]).toContain("Slide 1:");
  });
});

describe("findDeckProblems report", () => {
  const badChart: DeckSlide = {
    layout: "chart",
    title: "T",
    chartType: "bar",
  };

  it("says how many problems it left out", () => {
    const problems = problemsOf(...new Array<DeckSlide>(13).fill(badChart));

    expect(problems).toHaveLength(11);
    expect(problems.at(-1)).toBe("And 3 more problems like these.");
  });

  it("checks the fit of the other slides in the same call", () => {
    const problems = problemsOf(badChart, {
      layout: "title",
      title: "a\n".repeat(20),
    });

    expect(problems).toEqual([
      expect.stringContaining("Slide 1: a chart slide needs"),
      "Slide 2: the title does not fit the slide; shorten it.",
    ]);
  });

  it("checks a table put on a slide of another layout", () => {
    const problems = problemsOf({
      layout: "title",
      title: "T",
      tableHeader: ["a"],
      tableRows: [new Array(7).fill("x")],
    });

    expect(problems).toEqual(["Slide 1: a table takes at most 6 columns."]);
  });
});
