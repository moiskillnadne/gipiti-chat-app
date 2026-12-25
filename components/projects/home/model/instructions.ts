/** The most the instructions may hold (the server's limit of v1). */
export const INSTRUCTIONS_LIMIT = 8000;

/** The counter shows from here on. */
export const INSTRUCTIONS_COUNTER_FROM = 7000;

export const INSTRUCTION_CHIPS = ["role", "tone", "format", "avoid"] as const;

export type InstructionChip = (typeof INSTRUCTION_CHIPS)[number];

/** The text with a ready line added on a line of its own. */
export const appendInstructionLine = (text: string, line: string): string => {
  const trimmed = text.trimEnd();

  return trimmed ? `${trimmed}\n${line}` : line;
};
