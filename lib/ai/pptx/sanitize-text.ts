import type { Deck } from "./deck-schema";

const CARRIAGE_RETURNS = /\r\n?/g;
/** Line and page breaks that are not legal XML become plain spaces. */
const BREAK_CONTROLS = /[\v\f]/g;
/** Everything XML 1.0 forbids, lone surrogates included (the `u` flag). */
const ILLEGAL_XML_CHARACTERS =
  /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/** One such character makes PowerPoint refuse the whole file. */
export const toXmlSafeText = (text: string): string =>
  text
    .replace(CARRIAGE_RETURNS, "\n")
    .replace(BREAK_CONTROLS, " ")
    .replace(ILLEGAL_XML_CHARACTERS, "");

const sanitizeValue = (value: unknown): unknown => {
  if (typeof value === "string") {
    return toXmlSafeText(value);
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, sanitizeValue(entry)])
    );
  }
  return value;
};

/** A copy of the deck with every string made safe for XML. */
export const sanitizeDeck = (deck: Deck): Deck =>
  // The walk keeps the shape and only rewrites strings.
  sanitizeValue(deck) as Deck;
