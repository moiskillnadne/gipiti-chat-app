import { flagsClient } from "@vercel/flags-core";

import { isLifecycleEmailsEnabled } from "@/server/flags";
import { withTimeout } from "@/server/with-timeout";

/** Every chat asks, so a slow flag service must not hold the answer. */
export const LIFECYCLE_EMAILS_FLAG_TIMEOUT_MS = 1000;

/**
 * Longer than the 3 s the library waits for its stream on a cold instance, so
 * that a slow connection is not read as a failure. Nobody waits for the job.
 */
export const LIFECYCLE_EMAILS_JOB_FLAG_TIMEOUT_MS = 5000;

/** `unknown`: nothing that may be relied on was read. */
export type LifecycleEmailsFlagState = "on" | "off" | "unknown";

const logUnreadFlag = (details: Record<string, string>): void => {
  console.warn("[email-preferences] could not read the flag", {
    flag: "isLifecycleEmailsEnabled",
    ...details,
  });
};

/**
 * For whoever writes a decision down, such as the job that sends the letters:
 * on `unknown` it must decide nothing and ask again later. The user is named
 * explicitly. Never rejects.
 *
 * Asks the client under the flags SDK, because the SDK cannot tell where an
 * answer came from: with the service unreachable the library answers from the
 * definitions bundled into the build, a plain `false` for a flag turned on
 * since. Only an answer given while the stream is connected counts
 * (`metrics.source` does not tell: it stays `embedded` on a live connection).
 *
 * So it ignores the SDK's override cookie, and answers `unknown` wherever there
 * is no connected flags service with this flag in it (tests, a local run
 * without `FLAGS`, before the flag is created).
 */
export const readLifecycleEmailsFlagState = async (
  userId: string
): Promise<LifecycleEmailsFlagState> => {
  try {
    const { value, metrics } = await withTimeout(
      flagsClient.evaluate<boolean>(isLifecycleEmailsEnabled.key, undefined, {
        user: { id: userId },
      }),
      LIFECYCLE_EMAILS_JOB_FLAG_TIMEOUT_MS
    );

    if (value === undefined || metrics?.connectionState !== "connected") {
      logUnreadFlag({
        connectionState: metrics?.connectionState ?? "none",
      });

      return "unknown";
    }

    return value ? "on" : "off";
  } catch (error) {
    logUnreadFlag({
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return "unknown";
  }
};

/**
 * For the screens: the flag as the SDK reads it for this request, overrides
 * included. One that cannot be read in time counts as off. Never rejects.
 */
export const readLifecycleEmailsFlag = async (
  userId: string
): Promise<boolean> => {
  try {
    return await withTimeout(
      isLifecycleEmailsEnabled.run({ identify: { user: { id: userId } } }),
      LIFECYCLE_EMAILS_FLAG_TIMEOUT_MS
    );
  } catch (error) {
    logUnreadFlag({
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
