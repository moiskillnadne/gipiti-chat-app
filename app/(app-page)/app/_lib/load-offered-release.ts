import { getAppRelease } from "@/lib/app-release/get-app-release";
import type { AppRelease } from "@/lib/app-release/release-schema";

/** The release this visitor may see, or null: then `/app` is 404. */
export const loadOfferedRelease = async (
  isFlagOn: () => Promise<boolean>
): Promise<AppRelease | null> => {
  const release = getAppRelease();
  // No release, no question for the flag.
  if (!release) {
    return null;
  }

  return (await isFlagOn()) ? release : null;
};
