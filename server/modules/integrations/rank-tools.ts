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

/** "issues" finds "issue", and "event" finds "events". */
const isSameWord = (left: string, right: string): boolean =>
  left.startsWith(right) || right.startsWith(left);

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
  queryWords: string[]
): Match => {
  const nameWords = toWords(tool.name);
  const descriptionWords = toWords(tool.description);
  const countIn = (words: string[]): number =>
    queryWords.filter((word) => words.some((other) => isSameWord(other, word)))
      .length;
  const inName = countIn(nameWords);

  return {
    isExactName: tool.name.toLowerCase() === query.trim().toLowerCase(),
    inName,
    extraInName: inName > 0 ? Math.max(0, nameWords.length - inName) : 0,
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
  query: string
): IntegrationTool[] => {
  const queryWords = [...new Set(toWords(query))];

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
