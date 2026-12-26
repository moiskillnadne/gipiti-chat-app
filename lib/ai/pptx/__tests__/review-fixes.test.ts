import { describe, expect, it } from "vitest";

import { quoteValue } from "../adjustments";
import { findDeckProblems } from "../deck-checks";
import {
  type Deck,
  type DeckSlide,
  deckSchema,
  MAX_OUTPUT_PAGES,
} from "../deck-schema";
import { resolveFont } from "../fonts";
import type { SlidePage } from "../plan-context";
import { planPages } from "../plan-pages";

const IMAGE_URL = "https://blob.example/photo.png";
const SPACES = /\s/g;
const LONE_SURROGATE = /\p{Cs}/u;

const plan = (...slides: DeckSlide[]): SlidePage[] =>
  planPages({ title: "D", slides });

const notesOf = (pages: SlidePage[]): string[] =>
  pages.flatMap((page) => page.adjustments);

const columnTitlesOf = (page: SlidePage): number[] =>
  page.texts
    .filter((text) => text.role === "column title")
    .map((text) => text.fontSize);

describe("a tall table cell", () => {
  const cell = Array.from(
    { length: 120 },
    (_, index) => `w${index} ${"ш".repeat(76)}`
  ).join(" ");
  const slide: DeckSlide = {
    layout: "table",
    title: "T",
    tableHeader: ["a"],
    tableRows: [[cell]],
  };

  it.each([38, 40, 44, 48, 50, 52, 54])("loses no word at %i pt", (size) => {
    const deck: Deck = { title: "D", slides: [{ ...slide, textSize: size }] };

    const pages = planPages(deck);

    const written = pages
      .flatMap((page) => page.table?.rows ?? [])
      .join("")
      .replace(SPACES, "");
    const isRefused = findDeckProblems(deck).length > 0;
    expect(isRefused || written === cell.replace(SPACES, "")).toBe(true);
    expect(isRefused || pages.length <= MAX_OUTPUT_PAGES).toBe(true);
  });
});

describe("words broken at an asked size", () => {
  const broken = "long words are broken across lines";

  it("are noted for a table, which keeps the size", () => {
    const header = [
      "№",
      "Ответственный",
      "Комментарий",
      "Подразделение",
      "Местоположение",
      "Финансирование",
    ];

    const pages = plan({
      layout: "table",
      title: "T",
      tableHeader: header,
      tableRows: Array.from({ length: 12 }, () => header.map(() => "1")),
      textSize: 28,
    });

    expect(pages[0].table?.fontSize).toBe(28);
    expect(notesOf(pages)).toContainEqual(
      expect.stringContaining(`at 28 pt ${broken}`)
    );
  });

  it("are noted for a narrow column", () => {
    const pages = plan({
      layout: "two_columns",
      title: "T",
      leftBullets: ["Ответственный"],
      rightBullets: ["a"],
      columns: "wide_right",
      textSize: 44,
    });

    expect(pages[0].lists[0].fontSize).toBe(44);
    expect(notesOf(pages)).toEqual([
      expect.stringContaining(`at 44 pt ${broken}`),
    ]);
  });
});

describe("an image asked beside text", () => {
  const slide: DeckSlide = {
    layout: "two_columns",
    title: "T",
    imageUrl: IMAGE_URL,
    imagePosition: "left",
    rightBullets: ["a"],
  };

  it("shares a slide with the only column that has a list", () => {
    const pages = plan({ ...slide, rightTitle: "Right" });

    expect(pages).toHaveLength(1);
    const [{ image, lists, texts }] = pages;
    expect(image?.rect.x).toBeLessThan(lists[0].rect.x);
    expect(texts.map((text) => text.text)).toEqual(["Right"]);
    expect(texts[0].rect.x).toBe(lists[0].rect.x);
    expect(notesOf(pages)).toEqual([]);
  });

  it("lets the asked side win over the free one", () => {
    const [{ image, lists }] = plan({ ...slide, imagePosition: "right" });

    expect(image?.rect.x).toBeGreaterThan(lists[0].rect.x);
  });

  it.each<[string, Partial<DeckSlide>]>([
    ["two lists", { leftBullets: ["b"] }],
    ["a title over the empty column", { leftTitle: "Left" }],
    [
      "a table",
      {
        layout: "table",
        rightBullets: undefined,
        tableHeader: ["a"],
        tableRows: [["1"]],
      },
    ],
    ["a cover", { layout: "title", rightBullets: undefined }],
  ])("says when the image gets its own slide because of %s", (_, extra) => {
    const pages = plan({ ...slide, ...extra });

    const alone = pages.filter((page) => page.image);
    expect(alone).toHaveLength(1);
    expect(alone[0].lists).toEqual([]);
    expect(alone[0].image?.rect.w).toBeGreaterThan(10);
    expect(notesOf(pages)).toContainEqual(
      expect.stringContaining("slide of its own")
    );
  });

  it("changes nothing without a side", () => {
    const pages = plan({ ...slide, imagePosition: undefined });

    expect(pages).toHaveLength(2);
    expect(notesOf(pages)).toEqual([]);
  });
});

describe("column titles", () => {
  const columns: DeckSlide = {
    layout: "two_columns",
    title: "T",
    leftTitle: "Было",
    leftBullets: ["a"],
    rightTitle: "Стало",
    rightBullets: ["b"],
  };

  it("follow the text size, and their box with them", () => {
    const [page] = plan({ ...columns, textSize: 32 });

    expect(columnTitlesOf(page)).toEqual([32, 32]);
    const [heading] = page.texts;
    expect(page.lists[0].rect.y).toBeGreaterThan(
      heading.rect.y + heading.rect.h
    );
    expect(heading.rect.h).toBeGreaterThanOrEqual((32 * 1.2) / 72);
    expect(page.adjustments).toEqual([]);
  });

  it("say when they had to be smaller", () => {
    const [page] = plan({
      ...columns,
      leftTitle: "Очень длинный заголовок левой колонки",
      textSize: 40,
    });

    expect(columnTitlesOf(page)[0]).toBeLessThan(40);
    expect(page.adjustments).toEqual([
      expect.stringContaining("the column title does not fit at 40 pt"),
    ]);
  });

  it("take the text size when they are all there is", () => {
    const [page] = plan({
      ...columns,
      leftBullets: undefined,
      rightBullets: undefined,
      textSize: 30,
    });

    expect(columnTitlesOf(page)).toEqual([30, 30]);
    expect(page.adjustments).toEqual([]);
  });

  it.each<[string, Partial<DeckSlide>]>([
    ["a narrow column", { columns: "wide_right" }],
    ["a large text size", { textSize: 60 }],
  ])("are not refused at full length in %s", (_, extra) => {
    const deck: Deck = {
      title: "D",
      font: "Unknown",
      slides: [{ ...columns, leftTitle: "Ш".repeat(80), ...extra }],
    };

    expect(findDeckProblems(deck)).toEqual([]);
  });
});

describe("the size named in a table's notes", () => {
  it("is the size used", () => {
    const header = "заголовок столбца ".repeat(5);

    const pages = plan({
      layout: "table",
      title: "T",
      tableHeader: [header, header, header, header],
      tableRows: Array.from({ length: 8 }, () => ["1", "2", "3", "4"]),
      textSize: 60,
    });

    const size = pages[0].table?.fontSize;
    expect(size).toBeLessThan(60);
    expect(pages.length).toBeGreaterThan(1);
    expect(notesOf(pages)).toContainEqual(
      expect.stringContaining(`at ${size} pt the content takes more than one`)
    );
    expect(notesOf(pages)).not.toContainEqual(
      expect.stringContaining("at 60 pt the content")
    );
  });
});

describe("values of a model", () => {
  it("are cut between characters", () => {
    const value = `a${"😀".repeat(100)}`;

    expect(quoteValue(value)).not.toMatch(LONE_SURROGATE);
    expect(resolveFont(value).name).not.toMatch(LONE_SURROGATE);
  });

  it("take the first font of a list", () => {
    expect(resolveFont('"Georgia", serif')).toMatchObject({
      name: "Georgia",
      isChecked: true,
    });
  });

  it.each(["28 points", "28 пт", "28 пунктов", "28 pt."])(
    "read the size %s",
    (textSize) => {
      const deck = deckSchema.parse({
        title: "D",
        slides: [{ layout: "bullets", title: "T", textSize }],
      });

      expect(deck.slides[0].textSize).toBe(28);
    }
  );

  it("find the hex in a colour sent as an object, or keep it to report", () => {
    const deck = deckSchema.parse({
      title: "D",
      accentColor: { hex: "#000" },
      textColor: ["#fff"],
      slides: [
        { layout: "bullets", title: "T", backgroundColor: { r: 0, g: 0 } },
      ],
    });

    expect(deck.accentColor).toBe("#000");
    expect(deck.textColor).toBe("#fff");
    expect(deck.slides[0].backgroundColor).toBe('{"r":0,"g":0}');
  });
});
