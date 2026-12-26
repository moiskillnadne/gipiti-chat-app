import { asSchema } from "ai";
import { describe, expect, it } from "vitest";

import { deckSchema } from "../deck-schema";

const parseSlide = (slide: Record<string, unknown>): unknown =>
  deckSchema.parse({
    title: "D",
    slides: [{ layout: "bullets", title: "T", ...slide }],
  }).slides[0];

const base = { layout: "bullets", title: "T" };

describe("repair of the tool input", () => {
  it("reads slides sent as a JSON string", () => {
    const slides = [{ ...base, bullets: ["x"] }];

    const deck = deckSchema.parse({
      title: "D",
      slides: JSON.stringify(slides),
    });

    expect(deck.slides).toEqual(slides);
  });

  it("reads nested arrays sent as JSON strings", () => {
    const slide = parseSlide({
      bullets: '["a","b"]',
      tableRows: '[["1"],["2"]]',
      chartSeries: '[{"name":"s","values":"[1,2]"}]',
    });

    expect(slide).toEqual({
      ...base,
      bullets: ["a", "b"],
      tableRows: [["1"], ["2"]],
      chartSeries: [{ name: "s", values: [1, 2] }],
    });
  });

  it("makes a list of a lone string, brackets or not", () => {
    expect(parseSlide({ bullets: "[1] источник" })).toEqual({
      ...base,
      bullets: ["[1] источник"],
    });
    expect(parseSlide({ tableHeader: "a" })).toEqual({
      ...base,
      tableHeader: ["a"],
    });
  });

  it("treats blank placeholders as absent", () => {
    const slide = parseSlide({
      bullets: [""],
      tableHeader: [""],
      tableRows: [[""]],
      chartLabels: [""],
      chartSeries: [{ name: "", values: [] }],
    });

    expect(slide).toEqual({ ...base, bullets: [] });
  });

  it("gives a series without a name an empty one", () => {
    expect(parseSlide({ chartSeries: [{ values: [1] }] })).toEqual({
      ...base,
      chartSeries: [{ name: "", values: [1] }],
    });
  });

  it.each([
    ["4,2", 4.2],
    ["-0,125", -0.125],
    ["12,50", 12.5],
  ])("reads %s as a decimal number", (text, value) => {
    expect(
      parseSlide({ chartSeries: [{ name: "s", values: [text] }] })
    ).toEqual({ ...base, chartSeries: [{ name: "s", values: [value] }] });
  });

  it.each(["1,234,567", "1,234", "1 200", "4,2%"])(
    "leaves the ambiguous %s to be refused",
    (text) => {
      expect(() =>
        parseSlide({ chartSeries: [{ name: "s", values: [text] }] })
      ).toThrow();
    }
  );
});

describe("repair of style fields", () => {
  it.each([
    ["28pt", 28],
    ["28", 28],
    ["28,5 px", 28.5],
    ["28 пт", 28],
    ["крупный", 0],
  ])("reads the size %s", (text, size) => {
    expect(parseSlide({ textSize: text })).toEqual({
      ...base,
      textSize: size,
    });
  });

  it.each([
    ["align", "Centre", "center"],
    ["align", "middle", "center"],
    ["imagePosition", "Left", "left"],
    ["imagePosition", "full-width", "full"],
    ["columns", "wide-left", "wide_left"],
    ["columns", "Wider Right", "wide_right"],
    ["align", "justify", "justify"],
  ])("reads %s %s", (field, value, repaired) => {
    expect(parseSlide({ [field]: value })).toEqual({
      ...base,
      [field]: repaired,
    });
  });

  it("treats empty and default choices as absent", () => {
    const deck = deckSchema.parse({
      title: "D",
      font: "",
      accentColor: null,
      textColor: "default",
      slides: [
        { ...base, align: "auto", textSize: "", backgroundColor: "none" },
      ],
    });

    expect(deck.font).toBeUndefined();
    expect(deck.textColor).toBeUndefined();
    expect(deck.slides[0]).toEqual(base);
  });

  it("takes a colour with or without #, or as a number", () => {
    expect(parseSlide({ textColor: "0af", titleColor: 112_233 })).toEqual({
      ...base,
      textColor: "0af",
      titleColor: "112233",
    });
  });
});

describe("slides sent as a string", () => {
  const sent = {
    title: "D",
    slides:
      '[{"layout": "title", "title": "T"}, {"layout": "two_columns", "title": "C", "leftBullets": "[\\"a\\"]", "rightBullets": "[\\"b\\"]"}, {"layout": "chart", "title": "G", "chartType": "bar", "chartLabels": "[\\"x\\"]", "chartSeries": "[{\\"name\\": \\"s\\", \\"values\\": [1]}]"}]',
  };

  it("pass the validation the SDK runs on a tool call", async () => {
    const result = await asSchema(deckSchema).validate?.(sent);

    expect(result).toMatchObject({
      success: true,
      value: {
        slides: [
          { layout: "title" },
          { leftBullets: ["a"], rightBullets: ["b"] },
          { chartLabels: ["x"], chartSeries: [{ name: "s", values: [1] }] },
        ],
      },
    });
  });

  it.each(['[{"layout": "title", "title": "T"', "title slide"])(
    "are left to be refused when %s is not an array",
    (slides) => {
      expect(deckSchema.safeParse({ title: "D", slides }).success).toBe(false);
    }
  );
});
