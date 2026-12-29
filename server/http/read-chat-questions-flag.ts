import { isChatQuestionsEnabled } from "@/server/flags";

/**
 * Whether the account's chat may show question cards, named explicitly: a
 * bearer caller has no cookie for the flag SDK to read. A flag that cannot be
 * read counts as off. Never rejects.
 */
export const readChatQuestionsFlag = async (
  userId: string
): Promise<boolean> => {
  try {
    return await isChatQuestionsEnabled.run({
      identify: { user: { id: userId } },
    });
  } catch (error) {
    console.warn("[chat-questions] could not read the flag", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
