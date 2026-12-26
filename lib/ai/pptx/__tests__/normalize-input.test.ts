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
