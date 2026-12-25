import type { ThemeName } from "./deck-schema";

/** Colours are RRGGBB without "#", the way pptxgenjs takes them. */
export type Theme = {
  background: string;
  text: string;
  muted: string;
  /** Decorative bar under titles; never used for text. */
  accent: string;
  tableHeaderFill: string;
  tableHeaderText: string;
  line: string;
  chartColors: string[];
};

export const THEMES: Record<ThemeName, Theme> = {
  light: {
    background: "FFFFFF",
    text: "1C1B17",
    muted: "5C5A52",
    accent: "E0AE00",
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
    background: "17171A",
    text: "F4F2EA",
    muted: "B4B1A6",
    accent: "F2C53D",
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
    background: "F7CF3C",
    text: "17150A",
    muted: "3D360F",
    accent: "17150A",
    tableHeaderFill: "17150A",
    tableHeaderText: "F7CF3C",
    line: "8A7420",
    chartColors: [
      "17150A",
      "1F4E8C",
      "8C2F1B",
      "1E6B45",
      "5B2A7A",
      "FFFFFF",
      "0F6B75",
      "6B6B63",
    ],
  },
};
