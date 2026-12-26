/** How many characters a fact may have, as `GET /memory` and the API count. */
export const MAX_FACT_LENGTH = 240;

const SPACES_AND_CONTROLS = /[\s\p{Cc}]+/gu;

/** The form the server stores a typed fact in (`to-stored-fact-text.ts`). */
export const normalizeFactText = (text: string): string =>
  text.replace(SPACES_AND_CONTROLS, " ").trim();

/** Code points after normalising: what the API's limit counts. */
export const countFactText = (text: string): number =>
  [...normalizeFactText(text)].length;

// What the server's comparison of two facts throws away (`toComparableFact`).
const INVISIBLE = /[\u00ad\u200b-\u200d\ufeff]/g;
const TRAILING_PUNCTUATION = /[.!;\s]+$/;

/** False for a text of invisible characters or full stops alone. */
export const saysSomething = (text: string): boolean =>
  text
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(TRAILING_PUNCTUATION, "")
    .trim() !== "";

export const isSavableFactText = (text: string): boolean =>
  saysSomething(text) && countFactText(text) <= MAX_FACT_LENGTH;
