/** Shown on a tile whose project name has no character to show. */
export const NO_LETTER_SIGN = "#";

/**
 * Firefox before 125 has no `Intl.Segmenter`, and Windows 7 stops at 115. This
 * module loads with the chat, so a bare `new` here takes the whole page down.
 */
const segmenter =
  "Segmenter" in Intl
    ? new Intl.Segmenter("ru", { granularity: "grapheme" })
    : null;

/** Without the segmenter a compound emoji gives only its first part. */
const readFirstCharacter = (text: string): string | undefined => {
  if (!segmenter) {
    return Array.from(text).at(0);
  }
  const [first] = segmenter.segment(text);

  return first?.segment;
};

/** The first grapheme of a name, upper-cased: an emoji stays whole. */
export const getFirstLetter = (name: string): string =>
  readFirstCharacter(name.trim())?.toLocaleUpperCase("ru") ?? NO_LETTER_SIGN;
