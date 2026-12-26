import { describe, expect, it } from "vitest";

import { findDeckProblems } from "../deck-checks";
import { type Deck, type DeckSlide, MAX_OUTPUT_PAGES } from "../deck-schema";
import { DEFAULT_GEOMETRY } from "../geometry";
import type { SlidePage } from "../plan-context";
import { planPages } from "../plan-pages";

const HOSTILE_TIME_LIMIT_MS = 2000;
const IMAGE_URL = "https://blob.example/photo.png";

const many = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `Пункт про рост номер ${index}`);

const plan = (...slides: DeckSlide[]): SlidePage[] =>
  planPages({ title: "D", slides });

const notesOf = (pages: SlidePage[]): string[] =>
  pages.flatMap((page) => page.adjustments);

const list: DeckSlide = { layout: "bullets", title: "T", bullets: ["a", "b"] };

describe("sizes asked for", () => {
  it("uses them as they are", () => {
    const [page] = plan({ ...list, textSize: 28, titleSize: 40 });

    expect(page.title.fontSize).toBe(40);
    expect(page.lists[0].fontSize).toBe(28);
    expect(page.adjustments).toEqual([]);
  });

  it("continues a long list on further slides at the same size", () => {
    const pages = plan({ ...list, bullets: many(30), textSize: 28 });

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flatMap((page) => page.lists[0].items)).toEqual(many(30));
    expect(new Set(pages.map((page) => page.lists[0].fontSize))).toEqual(
      new Set([28])
    );
    expect(notesOf(pages)).toEqual([
      expect.stringContaining("continues on the next"),
    ]);
  });

  it("keeps them between 10 and 60 pt and says so", () => {
    const [small] = plan({ ...list, textSize: 4 });
    const [big] = plan({ ...list, textSize: 90 });

    expect(small.lists[0].fontSize).toBe(10);
    expect(big.lists[0].fontSize).toBe(60);
    expect(small.adjustments[0]).toContain("10 pt instead of 4");
    expect(big.adjustments[0]).toContain("60 pt instead of 90");
  });

  it("ignores a size that is not a number", () => {
    const [page] = plan({ ...list, textSize: 0 });

    expect(page.lists[0].fontSize).toBe(24);
    expect(page.adjustments).toEqual([
      "textSize is not a size, so it was ignored.",
    ]);
  });

  it("makes a title that does not fit smaller and says so", () => {
    const [page] = plan({
      ...list,
      title: "Очень длинный заголовок про рост выручки во всех регионах",
      titleSize: 60,
    });

    expect(page.title.fontSize).toBeLessThan(60);
    expect(page.adjustments).toEqual([
      expect.stringContaining("the title does not fit at 60 pt"),
    ]);
  });

  it("applies the text size to a table and to a subtitle", () => {
    const [table] = plan({
      layout: "table",
      title: "T",
      tableHeader: ["a", "b"],
      tableRows: [["1", "2"]],
      textSize: 28,
    });
    const [cover] = plan({
      layout: "title",
      title: "T",
      subtitle: "s",
      textSize: 30,
    });

    expect(table.table?.fontSize).toBe(28);
    expect(cover.texts[0].fontSize).toBe(30);
  });

  it("reduces a table whose header leaves no room at that size", () => {
    const header = "заголовок столбца ".repeat(5);

    const [page] = plan({
      layout: "table",
      title: "T",
      tableHeader: [header, header, header, header],
      tableRows: [["1", "2", "3", "4"]],
      textSize: 60,
    });

    expect(page.table?.fontSize).toBeLessThan(60);
    expect(page.table?.bodyLines).toBeGreaterThanOrEqual(4);
    expect(notesOf([page])).toEqual([
      expect.stringContaining("the table does not fit at 60 pt"),
    ]);
  });

  it("drops them rather than refusing a deck that would be too long", () => {
    const deck: Deck = {
      title: "D",
      slides: [{ ...list, bullets: many(400), textSize: 60 }],
    };

    const pages = planPages(deck);

    expect(pages.length).toBeLessThanOrEqual(MAX_OUTPUT_PAGES);
    expect(pages[0].adjustments).toEqual([
      expect.stringContaining("textSize was ignored"),
    ]);
    expect(findDeckProblems(deck)).toEqual([]);
  });

  it("reports a style that the slide cannot use", () => {
    const [page] = plan({
      layout: "chart",
      title: "T",
      chartType: "bar",
      chartLabels: ["a"],
      chartSeries: [{ name: "s", values: [1] }],
      textSize: 20,
      imagePosition: "left",
      columns: "wide_left",
      align: "justify",
    });

    expect(page.adjustments).toEqual([
      expect.stringContaining("textSize changes nothing"),
      expect.stringContaining("imagePosition changes nothing"),
      expect.stringContaining("columns changes nothing"),
      'align "justify" is not supported, so it was ignored.',
    ]);
  });
});

describe("image beside a list", () => {
  const image: DeckSlide = {
    layout: "image",
    title: "T",
    imageUrl: IMAGE_URL,
    bullets: ["a"],
  };

  it.each(["left", "right"])("puts the image on the %s", (side) => {
    const pages = plan({ ...image, imagePosition: side });

    expect(pages).toHaveLength(1);
    const [{ image: picture, lists }] = pages;
    const isLeft = (picture?.rect.x ?? 0) < lists[0].rect.x;
    expect(isLeft).toBe(side === "left");
    expect(lists[0].items).toEqual(["a"]);
  });

  it("does the same for a list slide with an image", () => {
    const pages = plan({ ...image, layout: "bullets", imagePosition: "left" });

    expect(pages).toHaveLength(1);
    expect(pages[0].image).toBeDefined();
    expect(pages[0].lists).toHaveLength(1);
  });

  it("keeps separate slides without a side", () => {
    for (const imagePosition of [undefined, "full"]) {
      const pages = plan({ ...image, imagePosition });

      expect(pages).toHaveLength(2);
      expect(pages[0].lists).toEqual([]);
      expect(pages[1].image).toBeUndefined();
    }
  });

  it("takes the side alone when there is no list", () => {
    const [page] = plan({
      ...image,
      bullets: undefined,
      imagePosition: "right",
    });

    expect(page.image?.rect.x).toBeGreaterThan(DEFAULT_GEOMETRY.body.w / 2);
  });

  it("shows the image once when the list continues", () => {
    const pages = plan({
      ...image,
      bullets: many(40),
      imagePosition: "left",
    });

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.filter((page) => page.image)).toHaveLength(1);
    expect(pages.flatMap((page) => page.lists[0].items)).toEqual(many(40));
  });
});

describe("columns and geometry", () => {
  const columns: DeckSlide = {
    layout: "two_columns",
    title: "T",
    leftBullets: ["a"],
    rightBullets: ["b"],
  };

  it("widens one side", () => {
    const widthsOf = (split?: string): number[] =>
      plan({ ...columns, columns: split })[0].lists.map(({ rect }) => rect.w);

    const [left, right] = widthsOf();
    expect(left).toBeCloseTo(right);
    expect(widthsOf("wide_left")[0]).toBeGreaterThan(widthsOf("wide_left")[1]);
    expect(widthsOf("wide_right")[1]).toBeGreaterThan(
      widthsOf("wide_right")[0]
    );
  });

  it("places the blocks by the geometry it is given", () => {
    const body = { x: 1, y: 2, w: 8, h: 3 };

    const [page] = planPages({ title: "D", slides: [list] }, new Set(), {
      ...DEFAULT_GEOMETRY,
      body,
    });

    expect(page.lists[0].rect).toEqual(body);
  });

  it("fits less into a slide in a wider font", () => {
    const deck: Deck = {
      title: "D",
      slides: [
        { ...list, bullets: [new Array(400).fill("выручка растёт").join(" ")] },
      ],
    };

    expect(planPages({ ...deck, font: "Unknown Font" }).length).toBeGreaterThan(
      planPages(deck).length
    );
  });
});

describe("hostile styling", () => {
  const word = "ш".repeat(79_000);
  const header = "ш ".repeat(49);
  const hostile: [string, DeckSlide][] = [
    ["a huge word at 60 pt", { ...list, bullets: [word], textSize: 60 }],
    ["a huge word at 10 pt", { ...list, bullets: [word], textSize: 10 }],
    [
      "a huge word beside an image",
      {
        ...list,
        bullets: [word],
        textSize: 60,
        imageUrl: IMAGE_URL,
        imagePosition: "left",
      },
    ],
    [
      "many words at 10 pt",
      { ...list, bullets: ["шшш ".repeat(19_000)], textSize: 10 },
    ],
    [
      "long table headers at 60 pt",
      {
        layout: "table",
        title: "T",
        tableHeader: Array.from({ length: 6 }, () => header),
        tableRows: [[word, "", "", "", "", ""]],
        textSize: 60,
      },
    ],
  ];

  it.each(hostile)("is bounded for %s", (_, slide) => {
    const startedAt = performance.now();

    findDeckProblems({ title: "D", font: "Unknown", slides: [slide] });

    expect(performance.now() - startedAt).toBeLessThan(HOSTILE_TIME_LIMIT_MS);
  });
});
