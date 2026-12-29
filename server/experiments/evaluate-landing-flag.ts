import { isNewLandingEnabled } from "@/server/flags";

/** The home page must not wait longer than this for the flag. */
export const LANDING_FLAG_TIMEOUT_MS = 500;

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
 * Whether this browser is in the new home page's half. Never throws: an error
 * or a slow answer means the old page, logged once per server instance.
 */
export const evaluateLandingFlag = async (
  visitorId: string
): Promise<boolean> => {
  const { timeout, cancel } = rejectAfter(LANDING_FLAG_TIMEOUT_MS);

  try {
    return await Promise.race([
      isNewLandingEnabled.run({ identify: { visitor: { id: visitorId } } }),
      timeout,
    ]);
  } catch (error) {
    if (!hasLoggedFailure) {
      hasLoggedFailure = true;
      console.error(
        "[landing] the flag could not be read; serving the old page:",
        error
      );
    }

    return false;
  } finally {
    cancel();
  }
};
