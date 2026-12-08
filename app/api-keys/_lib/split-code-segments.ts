export type TextSegment = { text: string; isCode: boolean };

/**
 * Splits a message into plain text and `code` pieces: the in-house i18n has no
 * rich text, so a message marks code with backticks and the component renders
 * those pieces in `<code>`. An unpaired backtick stays as plain text.
 */
export const splitCodeSegments = (message: string): TextSegment[] => {
  const pieces = message.split("`");
  const hasUnpairedBacktick = pieces.length % 2 === 0;
  if (hasUnpairedBacktick) {
    return [{ text: message, isCode: false }];
  }

  return pieces
    .map((text, index) => ({ text, isCode: index % 2 === 1 }))
    .filter((segment) => segment.text !== "");
};
