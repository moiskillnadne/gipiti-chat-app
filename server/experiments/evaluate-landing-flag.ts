import type { LandingFlagOutcome } from "@/lib/experiments/landing-experiment";
import { isNewLandingEnabled } from "@/server/flags";

/** The home page must not wait longer than this for the flag. */
export const LANDING_FLAG_TIMEOUT_MS = 1000;

let hasLoggedFailure = false;

const rejectAfter = (
  milliseconds: number
): { timeout: Promise<never>; cancel: () => void } => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`no answer in ${milliseconds} ms`)),
      milliseconds
    );
  });

  return { timeout, cancel: () => clearTimeout(timer) };
};

/**
 * Which half of the home page test this browser is in. Never throws: an error
 * or a slow answer is `failed`, which the caller must tell from `old` so that
 * the exposure is left out of the test. Logged once per server instance.
 */
export const evaluateLandingFlag = async (
  visitorId: string
): Promise<LandingFlagOutcome> => {
  const { timeout, cancel } = rejectAfter(LANDING_FLAG_TIMEOUT_MS);

  try {
    const isNew = await Promise.race([
      isNewLandingEnabled.run({ identify: { visitor: { id: visitorId } } }),
      timeout,
    ]);

    return isNew ? "new" : "old";
  } catch (error) {
    if (!hasLoggedFailure) {
      hasLoggedFailure = true;
      console.error(
        "[landing] the flag could not be read; serving the old page:",
        error
      );
    }

    return "failed";
  } finally {
    cancel();
  }
};
