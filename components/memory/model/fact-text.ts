/** How many characters a fact may have, as `GET /memory` and the API count. */
export const MAX_FACT_LENGTH = 240;

const SPACES_AND_CONTROLS = /[\s\p{Cc}]+/gu;

/** The form the server stores a typed fact in (`to-stored-fact-text.ts`). */
export const normalizeFactText = (text: string): string =>
  text.replace(SPACES_AND_CONTROLS, " ").trim();

/** Code points after normalising: what the API's limit counts. */
export const countFactText = (text: string): number =>
  [...normalizeFactText(text)].length;

export const isSavableFactText = (text: string): boolean => {
  const length = countFactText(text);

  return length > 0 && length <= MAX_FACT_LENGTH;
};
