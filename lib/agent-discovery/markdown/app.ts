import { getAppRelease } from "@/lib/app-release/get-app-release";
import { toAndroidVersion, toMegabytes } from "@/lib/app-release/release-facts";
import { findReleaseFile } from "@/lib/app-release/release-schema";
import { getTranslations } from "@/lib/i18n/translate";
import { isAppPageOnForEveryone } from "@/server/flags";

import { absoluteUrl } from "../constants";

const STEPS = ["download", "open", "allow", "install"] as const;

/** The page of the Android app, or null until everyone can open it. */
export const buildAppPageMarkdown = async (): Promise<string | null> => {
  const release = getAppRelease();
  const mainFile = release && findReleaseFile(release, "arm64-v8a");
  if (!(release && mainFile && !release.isDownloadPaused)) {
    return null;
  }
  if (!(await isAppPageOnForEveryone())) {
    return null;
  }

  const t = await getTranslations("appPage");
  const oldFile = findReleaseFile(release, "armeabi-v7a");
  const meta = t("meta", {
    version: release.version,
    size: t("size", { megabytes: toMegabytes(mainFile.bytes) }),
    android: toAndroidVersion(mainFile.minSdk),
  });

  return [
    `# ${t("title")}`,
    "",
    meta,
    "",
    `- [${t("markdownDownload")}](${absoluteUrl("/app/android")})`,
    ...(oldFile
      ? [`- [${t("downloadOld")}](${absoluteUrl("/app/android-32")})`]
      : []),
    "",
    `## ${t("stepsTitle")}`,
    "",
    ...STEPS.flatMap((step, position) => [
      `${position + 1}. ${t(`steps.${step}Title`)}. ${t(`steps.${step}Text`, { file: mainFile.name })}`,
    ]),
    "",
    t("whyText"),
    "",
    `## ${t("markdownChecksums")}`,
    "",
    `- ${mainFile.name}: \`${mainFile.sha256}\``,
    ...(oldFile ? [`- ${oldFile.name}: \`${oldFile.sha256}\``] : []),
    "",
  ].join("\n");
};
