import { PUBLISHED_RELEASE } from "./published-release";
import type { AppRelease } from "./release-schema";
import { SAMPLE_RELEASE } from "./sample-release";

/**
 * `APP_RELEASE_SAMPLE` puts the sample in place of the published release: `1`
 * as it is, `paused` with its download paused. Only outside production and
 * outside Vercel: a deployed site never offers a file that does not exist.
 */
const readSampleRelease = (): AppRelease | null => {
  const mode = process.env.APP_RELEASE_SAMPLE;
  const isDeployed =
    process.env.NODE_ENV === "production" ||
    Boolean(process.env.VERCEL) ||
    Boolean(process.env.VERCEL_ENV);
  if (isDeployed || !(mode === "1" || mode === "paused")) {
    return null;
  }

  return { ...SAMPLE_RELEASE, isDownloadPaused: mode === "paused" };
};

export const getAppRelease = (): AppRelease | null =>
  readSampleRelease() ?? PUBLISHED_RELEASE;
