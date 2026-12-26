import {
  FILE_PAGE_CHARS,
  MAX_SEARCH_PASSAGES,
  SEARCH_PASSAGE_CONTEXT_CHARS,
} from "./file-text-limits";
import { sliceText } from "./text-slices";

/** Words shorter than this are not searched for on their own. */
const MIN_WORD_LENGTH = 3;
const WHITE_SPACE = /\s+/;

export const countPages = (text: string): number =>
  Math.max(1, Math.ceil(text.length / FILE_PAGE_CHARS));

/** Page `page` (1-based) of the text. */
export const readPage = (text: string, page: number): string =>
  sliceText(text, (page - 1) * FILE_PAGE_CHARS, page * FILE_PAGE_CHARS);

/**
 * Lower case with "ё" as "е", of the same length as `text`, so that a position
 * in it is a position in `text`. "İ" is the one letter that grows.
 */
const fold = (text: string): string =>
  text.replaceAll("İ", "I").toLowerCase().replaceAll("ё", "е");

const PATTERN_CHARS = /[.*+?^${}()|[\]\\]/g;

const escapePattern = (value: string): string =>
  value.replace(PATTERN_CHARS, "\\$&");

const findMatches = (text: string, pattern: string): number[] =>
  [...text.matchAll(new RegExp(pattern, "g"))].map((match) => match.index);

export type SearchPassage = { page: number; passage: string };

export type FileSearchResult = {
  totalMatches: number;
  matches: SearchPassage[];
};

/**
 * The places of the query in the text: the words in a row, with any white
 * space between them, or, when there are none, any one of the words.
 */
export const searchFileText = (
  text: string,
  query: string
): FileSearchResult => {
  const words = fold(query.normalize("NFC"))
    .split(WHITE_SPACE)
    .filter(Boolean)
    .map(escapePattern);
  if (words.length === 0) {
    return { totalMatches: 0, matches: [] };
  }
  const folded = fold(text);
  let positions = findMatches(folded, words.join("\\s+"));
  const longWords = words.filter((word) => word.length >= MIN_WORD_LENGTH);
  if (positions.length === 0 && words.length > 1 && longWords.length > 0) {
    positions = findMatches(folded, longWords.join("|"));
  }

  const matches: SearchPassage[] = [];
  let shownUntil = 0;
  for (const position of positions) {
    if (matches.length === MAX_SEARCH_PASSAGES) {
      break;
    }
    // Already inside the passage before it.
    if (position < shownUntil) {
      continue;
    }
    shownUntil = position + SEARCH_PASSAGE_CONTEXT_CHARS;
    matches.push({
      page: Math.floor(position / FILE_PAGE_CHARS) + 1,
      passage: sliceText(
        text,
        Math.max(0, position - SEARCH_PASSAGE_CONTEXT_CHARS),
        shownUntil
      ),
    });
  }

  return { totalMatches: positions.length, matches };
};
