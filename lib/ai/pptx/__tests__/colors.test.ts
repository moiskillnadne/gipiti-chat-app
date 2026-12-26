import { describe, expect, it } from "vitest";

import {
  contrastRatio,
  deriveChartColors,
  ensureVisible,
  MIN_GRAPHIC_CONTRAST,
  MIN_TEXT_CONTRAST,
  parseHexColor,
  readableOn,
} from "../colors";

const BACKGROUNDS = ["FFFFFF", "000000", "0B1F44", "F7CF3C", "777777"];
const MIN_SERIES_DISTANCE = 25;

const distance = (first: string, second: string): number =>
  Math.hypot(
    ...[0, 2, 4].map(
      (at) =>
        Number.parseInt(first.slice(at, at + 2), 16) -
        Number.parseInt(second.slice(at, at + 2), 16)
    )
  );

describe("parseHexColor", () => {
  it.each([
    ["#0af", "00AAFF"],
    ["0A5FFF", "0A5FFF"],
    ["#0a5fff", "0A5FFF"],
    [" #FfF ", "FFFFFF"],
  ])("reads %s", (text, color) => {
    expect(parseHexColor(text)).toBe(color);
  });

  it.each(["blue", "#12", "#12345", "#1234567", "rgb(0,0,0)", "GGGGGG", ""])(
    "refuses %s",
    (text) => {
      expect(parseHexColor(text)).toBeNull();
    }
  );
});

describe("contrast", () => {
  it("is 21 between black and white and 1 for one colour", () => {
    expect(contrastRatio("000000", "FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("123456", "123456")).toBe(1);
  });

  it("finds a readable text colour for any background", () => {
    for (let level = 0; level <= 255; level += 1) {
      const channel = level.toString(16).padStart(2, "0").toUpperCase();
      const background = channel.repeat(3);

      expect(
        contrastRatio(readableOn(background), background)
      ).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it("keeps a colour that shows and changes one that does not", () => {
    expect(ensureVisible("0A5FFF", "FFFFFF")).toBe("0A5FFF");
    expect(
      contrastRatio(ensureVisible("0B1F44", "0B1F44"), "0B1F44")
    ).toBeGreaterThanOrEqual(MIN_GRAPHIC_CONTRAST);
  });
});

describe("deriveChartColors", () => {
  it.each(["0A5FFF", "808080", "000000", "F7CF3C"])(
    "gives eight distinct visible colours from %s",
    (accent) => {
      for (const background of BACKGROUNDS) {
        const colors = deriveChartColors(accent, background);

        expect(colors).toHaveLength(8);
        for (const [index, color] of colors.entries()) {
          expect(contrastRatio(color, background)).toBeGreaterThanOrEqual(
            MIN_GRAPHIC_CONTRAST
          );
          for (const other of colors.slice(index + 1)) {
            expect(distance(color, other)).toBeGreaterThan(MIN_SERIES_DISTANCE);
          }
        }
      }
    }
  );

  it("starts with the accent", () => {
    expect(deriveChartColors("0A5FFF", "FFFFFF")[0]).toBe("0A5FFF");
  });
});
