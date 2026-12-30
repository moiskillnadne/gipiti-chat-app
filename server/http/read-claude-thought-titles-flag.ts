import { isClaudeThoughtTitlesEnabled } from "@/server/flags";

/**
 * Whether the account's Claude turns ask for titles of their thoughts, named
 * explicitly: a bearer caller has no cookie for the flag SDK to read. A flag
 * that cannot be read counts as off. Never rejects.
 */
export const readClaudeThoughtTitlesFlag = async (
  userId: string
): Promise<boolean> => {
  try {
    return await isClaudeThoughtTitlesEnabled.run({
      identify: { user: { id: userId } },
    });
  } catch (error) {
    console.warn("[claude-thought-titles] could not read the flag", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
