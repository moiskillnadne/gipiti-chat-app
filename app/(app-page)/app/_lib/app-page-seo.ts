import type { Metadata } from "next";
import { toAndroidVersion, toMegabytes } from "@/lib/app-release/release-facts";
import {
  type AppRelease,
  findReleaseFile,
} from "@/lib/app-release/release-schema";
import type { TranslateFn } from "@/lib/i18n/translate";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { SITE_URL } from "@/lib/seo/site";

const PAGE_URL = `${SITE_URL}/app`;

/** `t` is scoped to the `appPage` namespace. */
export const buildAppPageMetadata = (t: TranslateFn): Metadata => {
  const title = t("metaTitle");
  const description = t("metaDescription");

  return {
    title: { absolute: title },
    description,
    alternates: { canonical: PAGE_URL },
    openGraph: {
      type: "website",
      locale: "ru_RU",
      siteName: "GIPITI",
      title,
      description,
      url: PAGE_URL,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: { card: "summary_large_image", title, description },
  };
};

/** Only what the release says: no rating, no reviews. */
export const buildAppPageJsonLd = (release: AppRelease) => {
  const mainFile = findReleaseFile(release, "arm64-v8a");

  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "GIPITI",
    url: PAGE_URL,
    applicationCategory: "UtilitiesApplication",
    softwareVersion: release.version,
    datePublished: release.date,
    ...(!release.isDownloadPaused && { downloadUrl: `${PAGE_URL}/android` }),
    ...(mainFile && {
      operatingSystem: `Android ${toAndroidVersion(mainFile.minSdk)}+`,
      fileSize: `${toMegabytes(mainFile.bytes)}MB`,
    }),
  };
};
