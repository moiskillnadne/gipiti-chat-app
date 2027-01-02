import { isChatSearchEnabled } from "@/server/flags";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { isChatSearchEnabledForUser } from "@/server/modules/memory/chat-search-setting";

/** What a text turn knows about the search across past chats. */
export type ChatSearchAccess = {
  /** The user's own switch. */
  isEnabledBySetting: boolean;
};

/**
 * Whether the account has the search of past chats at all, named explicitly: a
 * bearer caller has no cookie for the flag SDK to read. A flag that cannot be
 * read counts as off. Never rejects.
 */
export const readChatSearchFlag = async (userId: string): Promise<boolean> => {
  try {
    return await isChatSearchEnabled.run({
      identify: { user: { id: userId } },
    });
  } catch (error) {
    console.warn("[chat-search] could not read the flag", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};

/**
 * The flag and, only when it is on, the user's switch; undefined with the flag
 * off. A switch that cannot be read counts as off: privacy wins. Never rejects.
 */
export const readChatSearchAccess = async (
  userId: string
): Promise<ChatSearchAccess | undefined> => {
  if (!(await readChatSearchFlag(userId))) {
    return;
  }
  try {
    return {
      isEnabledBySetting: await isChatSearchEnabledForUser(userId),
    };
  } catch (error) {
    console.warn("[chat-search] could not read the setting", {
      ...describeErrorSafely(error),
    });

    return { isEnabledBySetting: false };
  }
};
