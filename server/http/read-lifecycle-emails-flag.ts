import { isLifecycleEmailsEnabled } from "@/server/flags";
import { withTimeout } from "@/server/with-timeout";

/** Every chat asks, so a slow flag service must not hold the answer. */
export const LIFECYCLE_EMAILS_FLAG_TIMEOUT_MS = 1000;

/** `unknown`: the flag could not be read in time. */
export type LifecycleEmailsFlagState = "on" | "off" | "unknown";

/**
 * For whoever writes a decision down, such as the job that sends the letters:
 * on `unknown` it must decide nothing and ask again later. The user is named
 * explicitly. Never rejects.
 */
export const readLifecycleEmailsFlagState = async (
  userId: string
): Promise<LifecycleEmailsFlagState> => {
  try {
    const isEnabled = await withTimeout(
      isLifecycleEmailsEnabled.run({ identify: { user: { id: userId } } }),
      LIFECYCLE_EMAILS_FLAG_TIMEOUT_MS
    );

    return isEnabled ? "on" : "off";
  } catch (error) {
    console.warn("[email-preferences] could not read the flag", {
      flag: "isLifecycleEmailsEnabled",
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return "unknown";
  }
};

/** For the screens: a flag that cannot be read counts as off. */
export const readLifecycleEmailsFlag = async (
  userId: string
): Promise<boolean> => (await readLifecycleEmailsFlagState(userId)) === "on";
