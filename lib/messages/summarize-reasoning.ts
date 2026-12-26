/** A bold first line, which is how OpenAI titles each reasoning summary. */
const BOLD_HEADING = /^\*\*([^*\n]+)\*\*[ \t]*(?:\n|$)/;
const BOLD_TEXT = /\*\*([^*]+)\*\*/g;
const FIRST_SENTENCE = /^.*?[.!?](\s|$)/;
const SUMMARY_MAX_LEN = 160;

/**
 * One plain-text line for a collapsed reasoning step: the bold heading when the
 * text starts with one, else the first sentence. The line is not rendered as
 * markdown, so bold markers are removed.
 */
export const summarizeReasoning = (text: string): string => {
  const trimmed = text.trim();
  const heading = trimmed.match(BOLD_HEADING)?.[1];
  const line = (heading ?? trimmed.replace(BOLD_TEXT, "$1"))
    .replace(/\s+/g, " ")
    .trim();
  const candidate = heading
    ? line
    : (line.match(FIRST_SENTENCE)?.[0].trim() ?? line);
  if (candidate.length <= SUMMARY_MAX_LEN) {
    return candidate;
  }
  return `${candidate.slice(0, SUMMARY_MAX_LEN - 1).trimEnd()}…`;
};
