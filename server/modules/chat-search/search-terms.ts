import {
  MAX_SEARCH_QUERY_CHARS,
  MAX_SEARCH_TERMS,
} from "@/server/modules/chat-search/limits";

export type SearchTerm = {
  word: string;
  /**
   * Looked for literally inside the lower-cased text; null for a word too
   * short to be looked for inside others.
   */
  piece: string | null;
  /** A code or a number: a chat that holds it as written comes first. */
  isCode: boolean;
};

const EDGE_PUNCTUATION_PATTERN = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const SPACES_PATTERN = /\s+/;
const MIN_SUBSTRING_CHARS = 3;
const DIGIT_PATTERN = /\d/;
const LONG_WORD_PATTERN = /^\p{L}{6,}$/u;
const ENDING_CHARS = 2;

/**
 * A long word is looked for without its ending: the Russian stemmer gives some
 * forms of one word different stems («ресторане» and «ресторан»). A code or a
 * number is looked for whole.
 */
const toPiece = (word: string): string =>
  LONG_WORD_PATTERN.test(word) ? word.slice(0, -ENDING_CHARS) : word;

/**
 * The words of a query, lower-cased, with «ё» as «е» (the texts are folded the
 * same way). A word keeps its inner punctuation, so a code or a number stays
 * whole; a query of punctuation alone is one word as it is.
 */
export const toSearchTerms = (query: string): SearchTerm[] => {
  const text = query
    // NUL cannot be sent to Postgres.
    .replaceAll("\u0000", " ")
    .slice(0, MAX_SEARCH_QUERY_CHARS)
    .toWellFormed()
    // A keyboard or a file system may send «ё» as «е» and a separate mark.
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .trim();
  if (!text) {
    return [];
  }
  const words = text
    .split(SPACES_PATTERN)
    .map((word) => word.replace(EDGE_PUNCTUATION_PATTERN, ""))
    .filter((word) => word.length > 0);
  const unique = [...new Set(words)].slice(0, MAX_SEARCH_TERMS);
  const terms = unique.length > 0 ? unique : [text];

  return terms.map((word) => {
    const piece =
      word.length >= MIN_SUBSTRING_CHARS || terms.length === 1
        ? toPiece(word)
        : null;

    return {
      word,
      piece,
      isCode: piece !== null && DIGIT_PATTERN.test(word),
    };
  });
};
