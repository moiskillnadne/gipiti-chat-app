/**
 * Cancels a stream or reader we are done with. Failing to cancel (it already
 * closed, or errored) changes nothing for the caller, so it is not reported.
 */
export const cancelQuietly = async (
  target: { cancel: () => Promise<void> } | null | undefined
): Promise<void> => {
  try {
    await target?.cancel();
  } catch {
    // Nothing is left to release.
  }
};
