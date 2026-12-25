/**
 * A project's instructions are one text for clients and a list of entries in
 * the database (`Project.context_entries`), which older clients still edit.
 */
const ENTRY_SEPARATOR = "\n\n";

export const joinInstructions = (contextEntries: string[]): string =>
  contextEntries.join(ENTRY_SEPARATOR);

/** The whole text as one entry; a blank text stores none. */
export const toContextEntries = (instructions: string): string[] =>
  instructions.trim() === "" ? [] : [instructions];
