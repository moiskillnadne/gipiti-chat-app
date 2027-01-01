import {
  formatReleaseDate,
  toAndroidVersion,
  toMegabytes,
} from "@/lib/app-release/release-facts";
import {
  type AppRelease,
  type AppReleaseFile,
  findReleaseFile,
} from "@/lib/app-release/release-schema";
import { useTranslations } from "@/lib/i18n/translate";

/** Everything the page shows about the release, computed from it. */
export type AppPageFacts = {
  version: string;
  date: string;
  size: string;
  android: string;
  mainFile: AppReleaseFile;
  oldFile: AppReleaseFile | undefined;
  notes: string[];
};

export const useAppPageFacts = (release: AppRelease): AppPageFacts => {
  const t = useTranslations("appPage");
  // The schema requires an arm64 file.
  const mainFile = findReleaseFile(release, "arm64-v8a") as AppReleaseFile;

  return {
    version: release.version,
    date: formatReleaseDate(release.date),
    size: t("size", { megabytes: toMegabytes(mainFile.bytes) }),
    android: toAndroidVersion(mainFile.minSdk),
    mainFile,
    oldFile: findReleaseFile(release, "armeabi-v7a"),
    notes: release.notes,
  };
};
