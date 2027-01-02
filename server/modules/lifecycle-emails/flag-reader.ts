import {
  type LifecycleEmailsFlagState,
  readLifecycleEmailsFlagState,
} from "@/server/http/read-lifecycle-emails-flag";

export type ReadFlag = (userId: string) => Promise<LifecycleEmailsFlagState>;

/**
 * One read per account and run. After the first unreadable answer nobody else
 * is asked: the flag service is the same for all, and one warning is enough.
 */
export const createFlagReader = (): ReadFlag => {
  const states = new Map<string, LifecycleEmailsFlagState>();
  let isUnreadable = false;

  return async (userId) => {
    if (isUnreadable) {
      return "unknown";
    }
    const state =
      states.get(userId) ?? (await readLifecycleEmailsFlagState(userId));
    states.set(userId, state);
    isUnreadable = state === "unknown";

    return state;
  };
};
