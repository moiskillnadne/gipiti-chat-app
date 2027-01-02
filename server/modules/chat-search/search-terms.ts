import {
  MAX_SEARCH_QUERY_CHARS,
  MAX_SEARCH_TERMS,
} from "@/server/modules/chat-search/limits";

export type SearchTerm = {
  word: string;
  /** In every text `pattern` matches: a cheap test before the regex. */
  needle: string;
  /** A Postgres regex of the word as written, over the lower-cased text. */
  pattern: string;
  /** Letters only, so the stemmer can tell other forms of it. */
  isLetters: boolean;
};

const EDGE_PUNCTUATION_PATTERN = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu;
const SPACES_PATTERN = /\s+/;
const LETTERS_PATTERN = /^\p{L}+$/u;
/** ASCII punctuation only: a backslash before a letter is a regex error. */
const REGEX_SYMBOL_PATTERN = /[!-/:-@[-`{-~]/g;
const MIN_PART_OF_CODE_CHARS = 4;
const MIN_LONG_WORD_CHARS = 7;
const ENDING_CHARS = 2;
const NOT_AFTER_WORD = "(?<![[:alnum:]])";
const NOT_BEFORE_WORD = "(?![[:alnum:]+#])";

const escapeRegex = (text: string): string =>
  text.replace(REGEX_SYMBOL_PATTERN, "\\$&");

/**
 * How a word is found as written:
 * - a code or a number of four characters or more, also inside a longer one;
 * - a long word without its ending, at the start of a word, because the Russian
 *   stemmer gives some forms of one word different stems («ресторане» and
 *   «ресторан»);
 * - everything else as a whole word: «ии» is not «и», «ai» is not «air».
 */
const toSearchTerm = (word: string): SearchTerm => {
  const isLetters = LETTERS_PATTERN.test(word);
  if (!isLetters && word.length >= MIN_PART_OF_CODE_CHARS) {
    return { word, needle: word, pattern: escapeRegex(word), isLetters };
  }
  if (isLetters && word.length >= MIN_LONG_WORD_CHARS) {
    const start = word.slice(0, -ENDING_CHARS);

    return {
      word,
      needle: start,
      pattern: `${NOT_AFTER_WORD}${start}`,
      isLetters,
    };
  }

  return {
    word,
    needle: word,
    pattern: `${NOT_AFTER_WORD}${escapeRegex(word)}${NOT_BEFORE_WORD}`,
    isLetters,
  };
};

/**
 * The words of a query, lower-cased, with «ё» as «е» (the texts are folded the
 * same way). A word keeps its inner punctuation, so a code or a number stays
 * whole, and a trailing «+» or «#» (C++, C#); a query of punctuation alone is one word as it is.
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

  return terms.map(toSearchTerm);
};
