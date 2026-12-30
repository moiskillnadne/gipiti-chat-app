/** The message that answers a question card, as `buildAnswersText` writes it. */
const CARD_START = /^\*\*[^*\n]+\*\* {2}\n/;
/** Exactly two spaces end a question; an answer is trimmed and has none. */
const CARD_QUESTION_LINE = /^\*\*[^*\n]+\*\* {2}$/;

/**
 * What the user wrote themselves. The questions of a card are the assistant's
 * words; any other message is returned as it is.
 */
export const toUserWords = (text: string): string =>
  CARD_START.test(text)
    ? text
        .split("\n")
        .filter((line) => line.trim() !== "" && !CARD_QUESTION_LINE.test(line))
        .join("\n")
    : text;
