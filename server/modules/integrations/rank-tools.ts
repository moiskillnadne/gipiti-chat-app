import type { IntegrationTool } from "@/server/db/schema";

const MIN_WORD_CHARS = 3;
const CAMEL_BOUNDARY_PATTERN = /([a-z0-9])([A-Z])/g;
const WORD_SPLIT_PATTERN = /[^\p{L}\p{N}]+/u;

const toWords = (text: string): string[] =>
  text
    .replace(CAMEL_BOUNDARY_PATTERN, "$1 $2")
    .toLowerCase()
    .split(WORD_SPLIT_PATTERN)
    .filter((word) => word.length >= MIN_WORD_CHARS);

/** Words of a query that say nothing about which tool is meant. */
const STOP_WORDS: ReadonlySet<string> = new Set([
  "about",
  "and",
  "any",
  "for",
  "from",
  "into",
  "its",
  "one",
  "our",
  "please",
  "some",
  "that",
  "the",
  "this",
  "with",
]);

const UPDATE = ["update"];
const CREATE = ["create", "post"];
const FIND = ["search", "list", "get"];
const LETTER = ["message", "thread"];

/**
 * Everyday verbs, and the words the vendors' tools use for them. They count
 * only at the start of a query: in "list new events" and "issues assigned to
 * me" the same words are no verbs.
 */
const VERB_SYNONYMS: ReadonlyMap<string, readonly string[]> = new Map([
  ["change", UPDATE],
  ["move", UPDATE],
  ["set", UPDATE],
  ["assign", UPDATE],
  ["mark", UPDATE],
  ["edit", UPDATE],
  ["rename", UPDATE],
  ["close", UPDATE],
  ["reschedule", UPDATE],
  ["create", CREATE],
  ["add", CREATE],
  ["new", CREATE],
  ["make", CREATE],
  ["find", FIND],
  ["look", FIND],
  ["get", ["retrieve"]],
  ["remove", ["delete"]],
  ["answer", ["reply"]],
]);

/** Everyday names of things, anywhere in a query. */
const NOUN_SYNONYMS: ReadonlyMap<string, readonly string[]> = new Map([
  ["task", ["issue"]],
  ["ticket", ["issue"]],
  ["mail", LETTER],
  ["email", LETTER],
]);

/** What one service's tools call things, on top of the words above. */
export type SearchWords = {
  /** Other names of a thing, anywhere in a query. */
  synonyms: Readonly<Record<string, readonly string[]>>;
  /**
   * Words a query means without saying them. Only the word as written counts:
   * "shared disks" asks for no link.
   */
  implied: Readonly<Record<string, readonly string[]>>;
};

const NO_SEARCH_WORDS: SearchWords = { synonyms: {}, implied: {} };

const SUFFIXES = ["s", "es", "d", "ed", "ing"];

/** Whether `long` is a form of `short`: not any word that begins with it. */
const isFormOf = (long: string, short: string): boolean =>
  SUFFIXES.some((suffix) => long === `${short}${suffix}`) ||
  (short.endsWith("y") && long === `${short.slice(0, -1)}ies`) ||
  (short.endsWith("e") && long === `${short.slice(0, -1)}ing`);

/** "issues" finds "issue", and "event" finds "events". */
const isSameWord = (left: string, right: string): boolean =>
  left === right || isFormOf(left, right) || isFormOf(right, left);

const synonymsIn = (
  synonyms: ReadonlyMap<string, readonly string[]>,
  word: string
): readonly string[] =>
  [...synonyms].find(([key]) => isSameWord(word, key))?.[1] ?? [];

/** A word of the query with its synonyms: any of them counts as the word. */
const withSynonyms = (
  word: string,
  position: number,
  nouns: ReadonlyMap<string, readonly string[]>
): string[] => [
  word,
  ...synonymsIn(nouns, word),
  ...(position === 0 ? synonymsIn(VERB_SYNONYMS, word) : []),
];

type Match = {
  isExactName: boolean;
  /** Words of the query the tool's name has. */
  inName: number;
  /** Words of the name the query did not ask for, when any of it matched. */
  extraInName: number;
  inDescription: number;
};

const matchOf = (
  tool: IntegrationTool,
  query: string,
  queryWords: string[][]
): Match => {
  const nameWords = toWords(tool.name);
  const descriptionWords = toWords(tool.description);
  const isAmong = (word: string, others: readonly string[]): boolean =>
    others.some((other) => isSameWord(other, word));
  const countIn = (words: string[]): number =>
    queryWords.filter((forms) => forms.some((form) => isAmong(form, words)))
      .length;
  const askedFor = queryWords.flat();
  const inName = countIn(nameWords);

  return {
    isExactName: tool.name.toLowerCase() === query.trim().toLowerCase(),
    inName,
    // A word the name repeats is matched once: its second use is extra.
    extraInName:
      inName > 0
        ? nameWords.length -
          new Set(nameWords.filter((word) => isAmong(word, askedFor))).size
        : 0,
    inDescription: countIn(descriptionWords),
  };
};

/**
 * Tools by how well they match the query. A tool asked for by its exact name
 * comes first. Then the more words its name matches, and the less the name has
 * besides them ("UpdateIssue" before "UpdateIssueLabel"), then the words of the
 * description; equal ones keep the server's order.
 */
export const rankTools = (
  tools: readonly IntegrationTool[],
  query: string,
  { synonyms, implied }: SearchWords = NO_SEARCH_WORDS
): IntegrationTool[] => {
  const nouns = new Map([...NOUN_SYNONYMS, ...Object.entries(synonyms)]);
  const words = toWords(query);
  const unsaid = words.flatMap((word) =>
    Object.hasOwn(implied, word) ? implied[word] : []
  );
  const queryWords = [...new Set([...words, ...unsaid])]
    .filter((word) => !STOP_WORDS.has(word))
    .map((word, position) => withSynonyms(word, position, nouns));

  return tools
    .map((tool, index) => ({
      tool,
      index,
      match: matchOf(tool, query, queryWords),
    }))
    .sort(
      (left, right) =>
        Number(right.match.isExactName) - Number(left.match.isExactName) ||
        right.match.inName - left.match.inName ||
        left.match.extraInName - right.match.extraInName ||
        right.match.inDescription - left.match.inDescription ||
        left.index - right.index
    )
    .map(({ tool }) => tool);
};
