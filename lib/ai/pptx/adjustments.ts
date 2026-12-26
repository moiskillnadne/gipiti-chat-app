/** What was done differently from what was asked, told once per kind. */

import { toXmlSafeText } from "./sanitize-text";

const MAX_LINES = 12;
const MAX_QUOTED_LENGTH = 30;

/** The first characters of a text, never half of one. */
export const takeCharacters = (text: string, count: number): string =>
  // A character takes two code units at most.
  Array.from(text.slice(0, count * 2))
    .slice(0, count)
    .join("");

/** A value of the model, short enough to repeat in a note. */
export const quoteValue = (value: string): string =>
  `"${takeCharacters(value, MAX_QUOTED_LENGTH)}"`;

const toPrefix = (slides: number[], slideCount: number): string => {
  if (slides.length === slideCount && slideCount > 1) {
    return "All slides";
  }
  return `Slide${slides.length > 1 ? "s" : ""} ${slides.join(", ")}`;
};

/** `pageNotes[i]` are the notes about slide i + 1 of the file. */
export const listAdjustments = (
  deckNotes: string[],
  pageNotes: string[][]
): string[] => {
  const slidesByNote = new Map<string, Set<number>>();
  for (const [index, notes] of pageNotes.entries()) {
    for (const note of notes) {
      const slides = slidesByNote.get(note) ?? new Set<number>();
      slidesByNote.set(note, slides.add(index + 1));
    }
  }
  // A lone surrogate would make the stored tool result ill-formed.
  const lines = [
    ...deckNotes,
    ...Array.from(
      slidesByNote,
      ([note, slides]) => `${toPrefix([...slides], pageNotes.length)}: ${note}`
    ),
  ].map(toXmlSafeText);
  return lines.length > MAX_LINES
    ? [
        ...lines.slice(0, MAX_LINES),
        `And ${lines.length - MAX_LINES} more like these.`,
      ]
    : lines;
};
