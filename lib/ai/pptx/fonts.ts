/**
 * The fonts of a deck. Text is fitted by an estimate made for Arial, so every
 * other font has a factor: how much wider it sets the same text.
 */

import { takeCharacters } from "./adjustments";

export const DEFAULT_FONT = "Arial";

/**
 * Fonts that ship with Windows and macOS and cover Cyrillic. The factors were
 * measured from the advance widths (`hmtx`) of the macOS copies of the fonts:
 * the average advance of a Russian text, lowercase and uppercase in regular and
 * bold and digits in regular, divided by Arial's, taking the largest ratio and
 * no less than 1.
 */
const CHECKED_FONTS: ReadonlyMap<string, number> = new Map([
  [DEFAULT_FONT, 1],
  ["Georgia", 1.14],
  ["Times New Roman", 1.04],
  ["Verdana", 1.18],
  ["Tahoma", 1.05],
  ["Trebuchet MS", 1],
  ["Courier New", 1.18],
]);

export const CHECKED_FONT_NAMES = [...CHECKED_FONTS.keys()];

/** For a font nothing is known about: wider than any checked one. */
const UNKNOWN_FONT_FACTOR = 1.3;
const MAX_FONT_NAME_LENGTH = 64;
/** The name goes into XML attributes as it is, so no markup may stay. */
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}\p{Cs}<>&"'`\\]/gu;
const SPACES = /\s+/g;
/** "+mn-lt" and the like point at the theme instead of naming a font. */
const LEADING_PLUS = /^\++/;

export type DeckFont = {
  name: string;
  widthFactor: number;
  isChecked: boolean;
};

export const resolveFont = (requested = ""): DeckFont => {
  // "Georgia, serif" is a list of the web: the first one is meant.
  const [first] = requested.split(",", 1);
  const cleaned = first
    .replace(SPACES, " ")
    .replace(UNSAFE_CHARACTERS, "")
    .trim()
    .replace(LEADING_PLUS, "");
  const name = takeCharacters(cleaned, MAX_FONT_NAME_LENGTH).trim();
  if (!name) {
    return { name: DEFAULT_FONT, widthFactor: 1, isChecked: true };
  }
  const checked = CHECKED_FONT_NAMES.find(
    (font) => font.toLowerCase() === name.toLowerCase()
  );
  return {
    name: checked ?? name,
    widthFactor: CHECKED_FONTS.get(checked ?? "") ?? UNKNOWN_FONT_FACTOR,
    isChecked: Boolean(checked),
  };
};
