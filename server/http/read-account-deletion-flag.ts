import { isAccountDeletionEnabled } from "@/server/flags";

class FlagTimeoutError extends Error {
  constructor(milliseconds: number) {
    super(`no answer in ${milliseconds} ms`);
    this.name = "FlagTimeoutError";
  }
}

/** `read`, or a `FlagTimeoutError` once the time is over. Leaves no timer. */
const withTimeout = async <T>(
  read: Promise<T>,
  milliseconds: number
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new FlagTimeoutError(milliseconds)),
      milliseconds
    );
  });

  try {
    // `race` also takes the read's own late rejection.
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Whether account deletion is offered to this account, asked by `/me` and by
 * the deletion requests alike. The user is named explicitly: a bearer caller
 * has no cookie for the flag SDK to read. A flag that cannot be read, or not
 * within `timeoutMs` when one is given, counts as off. Never rejects.
 */
export const readAccountDeletionFlag = async (
  userId: string,
  { timeoutMs }: { timeoutMs?: number } = {}
): Promise<boolean> => {
  try {
    const read = isAccountDeletionEnabled.run({
      identify: { user: { id: userId } },
    });

    return await (timeoutMs === undefined
      ? read
      : withTimeout(read, timeoutMs));
  } catch (error) {
    console.warn("[account-deletion] could not read the flag", {
      flag: "isAccountDeletionEnabled",
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
