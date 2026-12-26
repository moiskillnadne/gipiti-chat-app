import { describe, expect, it } from "vitest";

import { contrastRatio, MIN_TEXT_CONTRAST } from "../colors";
import { THEME_NAMES } from "../deck-schema";
import { type PagePalette, resolveStyle } from "../resolve-style";
import { THEMES } from "../themes";

const KINDS = ["cover", "content"] as const;

/** The lowest contrast of anything written on the slide. */
const weakestContrast = (palette: PagePalette): number =>
  Math.min(
    ...[palette.title, palette.text, palette.muted].map((color) =>
      contrastRatio(color, palette.background)
    ),
    contrastRatio(palette.tableHeaderText, palette.tableHeaderFill)
  );

describe("resolveStyle", () => {
  it.each(THEME_NAMES)("leaves the %s theme as it is", (theme) => {
    for (const kind of KINDS) {
      const { palette, adjustments } = resolveStyle({
        theme,
        kind,
        deck: {},
        slide: {},
      });
      const base = kind === "cover" ? THEMES[theme].cover : THEMES[theme];

      expect(adjustments).toEqual([]);
      expect(palette).toEqual({
        background: base.background,
        title: base.text,
        text: base.text,
        muted: base.muted,
        accent: base.accent,
        tableHeaderFill: THEMES[theme].tableHeaderFill,
        tableHeaderText: THEMES[theme].tableHeaderText,
        line: THEMES[theme].line,
        chartColors: THEMES[theme].chartColors,
      });
    }
  });

  it("makes text follow a background given alone", () => {
    for (const theme of THEME_NAMES) {
      for (const kind of KINDS) {
        for (const backgroundColor of ["0B1F44", "F4A0A0", "777777"]) {
          const { palette, adjustments } = resolveStyle({
            theme,
            kind,
            deck: { backgroundColor },
            slide: {},
          });

          expect(palette.background).toBe(backgroundColor);
          expect(adjustments).toEqual([]);
          expect(weakestContrast(palette)).toBeGreaterThanOrEqual(
            MIN_TEXT_CONTRAST
          );
        }
      }
    }
  });

  it("replaces a text colour that cannot be read and says so", () => {
    const { palette, adjustments } = resolveStyle({
      kind: "content",
      deck: {},
      slide: { textColor: "#EEEEEE", titleColor: "#FAFAFA" },
    });

    expect(weakestContrast(palette)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(adjustments).toEqual([
      expect.stringContaining("textColor #EEEEEE cannot be read on #FFFFFF"),
      expect.stringContaining("titleColor #FAFAFA cannot be read"),
    ]);
  });

  it("ignores a colour it cannot read and says so", () => {
    const { palette, adjustments } = resolveStyle({
      kind: "content",
      deck: { accentColor: "синий", backgroundColor: "#0af" },
      slide: {},
    });

    expect(palette.background).toBe("00AAFF");
    // The theme's yellow does not show on this blue either.
    expect(palette.accent).toBe(palette.text);
    expect(adjustments).toEqual([
      'accentColor "синий" is not a hex colour, so it was ignored.',
    ]);
  });

  it("puts the slide's colours over the deck's", () => {
    const { palette } = resolveStyle({
      kind: "content",
      deck: { backgroundColor: "FFFFFF", textColor: "111111" },
      slide: { backgroundColor: "000000", textColor: "EEEEEE" },
    });

    expect(palette).toMatchObject({ background: "000000", text: "EEEEEE" });
  });

  it("derives the table and chart colours from the accent", () => {
    const { palette } = resolveStyle({
      kind: "content",
      deck: { accentColor: "0A5FFF" },
      slide: {},
    });

    expect(palette.accent).toBe("0A5FFF");
    expect(palette.tableHeaderFill).toBe("0A5FFF");
    expect(palette.chartColors[0]).toBe("0A5FFF");
    expect(weakestContrast(palette)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it("fills the cover of the colour theme with the accent", () => {
    const style = { theme: "color", kind: "cover", slide: {} } as const;

    const filled = resolveStyle({ ...style, deck: { accentColor: "0A5FFF" } });
    const own = resolveStyle({
      ...style,
      deck: { accentColor: "0A5FFF", backgroundColor: "FFFFFF" },
    });

    expect(filled.palette.background).toBe("0A5FFF");
    expect(filled.palette.accent).toBe(filled.palette.text);
    expect(weakestContrast(filled.palette)).toBeGreaterThanOrEqual(
      MIN_TEXT_CONTRAST
    );
    expect(own.palette).toMatchObject({
      background: "FFFFFF",
      accent: "0A5FFF",
    });
  });

  it("reports an accent that would vanish on the background", () => {
    const { palette, adjustments } = resolveStyle({
      kind: "content",
      deck: { accentColor: "0B1F44", backgroundColor: "0B1F44" },
      slide: {},
    });

    expect(palette.accent).not.toBe("0B1F44");
    expect(adjustments).toEqual([expect.stringContaining("nearly invisible")]);
  });
});
