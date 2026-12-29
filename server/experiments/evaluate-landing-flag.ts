import type { SiteFlagOutcome } from "@/lib/experiments/site-experiment";
import { isNewLandingEnabled } from "@/server/flags";

/** A public page must not wait longer than this for the flag. */
export const LANDING_FLAG_TIMEOUT_MS = 1000;

/**
 * After a failed read this instance answers `failed` at once for so long, so
 * that a flags outage costs a request a second only once in a while. The
 * library goes on connecting in the background.
 */
export const LANDING_FLAG_BACKOFF_MS = 10_000;

let hasLoggedFailure = false;
let backoffEndsAt = 0;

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
 * Which half of the public site test this browser is in. Never throws: an error
 * or a slow answer is `failed`, which the caller must tell from `old` so that
 * the exposure is left out of the test. Logged once per server instance, and not
 * asked again for a while after a failure.
 */
export const evaluateLandingFlag = async (
  visitorId: string
): Promise<SiteFlagOutcome> => {
  if (Date.now() < backoffEndsAt) {
    return "failed";
  }

  const { timeout, cancel } = rejectAfter(LANDING_FLAG_TIMEOUT_MS);

  try {
    const isNew = await Promise.race([
      isNewLandingEnabled.run({ identify: { visitor: { id: visitorId } } }),
      timeout,
    ]);

    return isNew ? "new" : "old";
  } catch (error) {
    backoffEndsAt = Date.now() + LANDING_FLAG_BACKOFF_MS;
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
