import type { ThemeName } from "./deck-schema";

/** Colours are RRGGBB without "#", the way pptxgenjs takes them. */
export type Palette = {
  background: string;
  text: string;
  muted: string;
  /** Decorative bar under titles; never used for text. */
  accent: string;
};

/** The palette of content slides, and that of title and section slides. */
export type Theme = Palette & {
  cover: Palette;
  tableHeaderFill: string;
  tableHeaderText: string;
  line: string;
  chartColors: string[];
};

const LIGHT: Palette = {
  background: "FFFFFF",
  text: "1C1B17",
  muted: "5C5A52",
  accent: "E0AE00",
};

const DARK: Palette = {
  background: "17171A",
  text: "F4F2EA",
  muted: "B4B1A6",
  accent: "F2C53D",
};

/** A whole yellow page is for covers only; content stays on white. */
const YELLOW: Palette = {
  background: "F7CF3C",
  text: "17150A",
  muted: "3D360F",
  accent: "17150A",
};

export const THEMES: Record<ThemeName, Theme> = {
  light: {
    ...LIGHT,
    cover: LIGHT,
    tableHeaderFill: "F8E7A0",
    tableHeaderText: "1C1B17",
    line: "D9D6CC",
    chartColors: [
      "C28A00",
      "2F6FB0",
      "2E8B62",
      "8A4FA8",
      "C2452D",
      "5A6472",
      "1F9AA8",
      "B03A72",
    ],
  },
  dark: {
    ...DARK,
    cover: DARK,
    tableHeaderFill: "3A3420",
    tableHeaderText: "FFE38A",
    line: "45433C",
    chartColors: [
      "F2C53D",
      "6FB1F0",
      "5FCB98",
      "C99BE8",
      "F2876F",
      "AEB8C6",
      "5AD1DC",
      "F08CC0",
    ],
  },
  color: {
    ...LIGHT,
    accent: "F2C53D",
    cover: YELLOW,
    tableHeaderFill: "17150A",
    tableHeaderText: "F7CF3C",
    line: "D9D6CC",
    chartColors: [
      "E0AE00",
      "17150A",
      "1F4E8C",
      "8C2F1B",
      "1E6B45",
      "5B2A7A",
      "0F6B75",
      "6B6B63",
    ],
  },
};
