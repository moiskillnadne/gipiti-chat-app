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
const HYPHENATED_PATTERN = /^\p{L}+(?:-\p{L}+)+$/u;
/** «идея», «музей»: a stem in «е» and its ending. */
const E_STEM_NOUN_PATTERN = /^(\p{L}{2,}е)(?:я|и|й|ю|е|ей|ям|ями|ях)$/u;
const E_STEM_ENDINGS = "(?:я|и|й|ю|е|ей|ям|ями|ях)";
/** ASCII punctuation only: a backslash before a letter is a regex error. */
const REGEX_SYMBOL_PATTERN = /[!-/:-@[-`{-~]/g;
const MIN_PART_OF_CODE_CHARS = 4;
const MIN_HYPHEN_PART_CHARS = 3;
const NOT_AFTER_WORD = "(?<![[:alnum:]])";
const NOT_BEFORE_WORD = "(?![[:alnum:]+#])";

const escapeRegex = (text: string): string =>
  text.replace(REGEX_SYMBOL_PATTERN, "\\$&");

/**
 * How a word is found as written (other forms of it are the stemmer's to tell,
 * in the query):
 * - a code or a number of four characters or more, also inside a longer one;
 * - a noun in «-ея», «-ей» by its stem and any of its endings, because the
 *   stemmer gives «идея» and «идеи» different stems;
 * - everything else as a whole word: «ии» is not «и», «ai» is not «air».
 */
const toSearchTerm = (word: string): SearchTerm => {
  const isLetters = LETTERS_PATTERN.test(word);
  if (!isLetters && word.length >= MIN_PART_OF_CODE_CHARS) {
    return { word, needle: word, pattern: escapeRegex(word), isLetters };
  }
  const eStem = E_STEM_NOUN_PATTERN.exec(word)?.[1];
  if (eStem) {
    return {
      word,
      needle: eStem,
      pattern: `${NOT_AFTER_WORD}${eStem}${E_STEM_ENDINGS}${NOT_BEFORE_WORD}`,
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
 * whole, and a trailing «+» or «#» (C++, C#). A word of letters and hyphens
 * is also looked for by its parts («бизнес-план», written apart); a query of
 * punctuation alone is one word as it is.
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
  const parts = words
    .filter((word) => HYPHENATED_PATTERN.test(word))
    .flatMap((word) => word.split("-"))
    .filter((part) => part.length >= MIN_HYPHEN_PART_CHARS);
  // The words as written come first, so the limit cuts parts before words.
  const unique = [...new Set([...words, ...parts])].slice(0, MAX_SEARCH_TERMS);
  const terms = unique.length > 0 ? unique : [text];

  return terms.map(toSearchTerm);
};
