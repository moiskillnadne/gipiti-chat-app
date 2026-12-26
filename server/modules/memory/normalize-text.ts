/**
 * The form in which two texts are compared: case, whitespace, the kind of
 * quote marks and dashes, and ё/е do not matter.
 */
export const normalizeForComparison = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[«»“”„‟‘’‚‛'`"]/g, '"')
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
