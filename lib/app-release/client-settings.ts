import type { AppRelease } from "./release-schema";

/** Where an outdated app is sent; `from=app` shows the update state. */
export const APP_UPDATE_URL = "https://gipiti.ru/app?from=app";

type ClientSettings = {
  latestVersion: string | null;
  updateUrl: string | null;
};

/** The release's version and page over the variables, while its file can be had. */
export const withAppRelease = <Settings extends ClientSettings>(
  settings: Settings,
  release: AppRelease | null
): Settings =>
  release && !release.isDownloadPaused
    ? { ...settings, latestVersion: release.version, updateUrl: APP_UPDATE_URL }
    : settings;
