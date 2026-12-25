import { describe, expect, it } from "vitest";

import { MAX_PIE_SLICES } from "../deck-schema";

import { THEMES, type Theme } from "../themes";

const channelLuminance = (value: number): number => {
  const share = value / 255;
  return share <= 0.040_45 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of an RRGGBB colour. */
const luminance = (hex: string): number => {
  const [red, green, blue] = [0, 2, 4].map((start) =>
    channelLuminance(Number.parseInt(hex.slice(start, start + 2), 16))
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrast = (first: string, second: string): number => {
  const [light, dark] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a
  );
  return (light + 0.05) / (dark + 0.05);
};

const MINIMUM_TEXT_CONTRAST = 4.5;

describe("THEMES", () => {
  it.each(Object.entries(THEMES))(
    "%s has a colour of its own for every pie slice",
    (_name, theme: Theme) => {
      expect(new Set(theme.chartColors).size).toBe(MAX_PIE_SLICES);
    }
  );

  it.each(Object.entries(THEMES))(
    "%s keeps its text readable",
    (_name, theme: Theme) => {
      const pairs = [
        [theme.text, theme.background],
        [theme.muted, theme.background],
        [theme.tableHeaderText, theme.tableHeaderFill],
      ];

      for (const [foreground, background] of pairs) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(
          MINIMUM_TEXT_CONTRAST
        );
      }
    }
  );
});
