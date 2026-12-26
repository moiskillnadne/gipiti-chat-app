const SPACES_AND_CONTROLS = /[\s\p{Cc}]+/gu;

/**
 * A fact the user typed, as it is stored: one line, single spaces, no control
 * characters. Nothing else about their words is changed.
 */
export const toStoredFactText = (text: string): string =>
  text.replace(SPACES_AND_CONTROLS, " ").trim();

/** Counted in code points, as the `varchar` column counts. */
export const countFactCharacters = (text: string): number => [...text].length;
