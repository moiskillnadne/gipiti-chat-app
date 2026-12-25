/** Shown on a tile whose project name has no character to show. */
export const NO_LETTER_SIGN = "#";

const segmenter = new Intl.Segmenter("ru", { granularity: "grapheme" });

/** The first grapheme of a name, upper-cased: an emoji stays whole. */
export const getFirstLetter = (name: string): string => {
  const [first] = segmenter.segment(name.trim());

  return first ? first.segment.toLocaleUpperCase("ru") : NO_LETTER_SIGN;
};
