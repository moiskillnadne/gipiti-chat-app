import type { ScopedMutator } from "swr";
import { API_KEYS_SWR_KEY } from "@/client/shared/api/swr-keys";

/**
 * Reloads the list of keys after a change. The change itself has already
 * succeeded, so a failed reload is not an error of that action: the list shows
 * its own "could not refresh" state.
 */
export const revalidateApiKeys = async (
  mutate: ScopedMutator
): Promise<void> => {
  try {
    await mutate(API_KEYS_SWR_KEY);
  } catch {
    // Shown by the list's own error state.
  }
};
