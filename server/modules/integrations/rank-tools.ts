import type { IntegrationTool } from "@/server/db/schema";

const NAME_MATCH_SCORE = 5;
const DESCRIPTION_MATCH_SCORE = 1;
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

const scoreOf = (tool: IntegrationTool, queryWords: string[]): number => {
  const nameWords = toWords(tool.name);
  const descriptionWords = toWords(tool.description);

  return queryWords.reduce((score, word) => {
    const isInName = nameWords.some((other) => isSameWord(other, word));
    const isInDescription = descriptionWords.some((other) =>
      isSameWord(other, word)
    );

    return (
      score +
      (isInName ? NAME_MATCH_SCORE : 0) +
      (isInDescription ? DESCRIPTION_MATCH_SCORE : 0)
    );
  }, 0);
};

/** Tools by how well they match the query; equal ones keep the server's order. */
export const rankTools = (
  tools: readonly IntegrationTool[],
  query: string
): IntegrationTool[] => {
  const queryWords = [...new Set(toWords(query))];

  return tools
    .map((tool, index) => ({ tool, index, score: scoreOf(tool, queryWords) }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ tool }) => tool);
};
