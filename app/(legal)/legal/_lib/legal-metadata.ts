import type { Metadata } from "next";

import { getTranslations } from "@/lib/i18n/server-translate";
import { canonicalUrl } from "@/lib/seo/site";

export type LegalPageName = "offer" | "privacy" | "requisites" | "support";

/** The metadata of a legal page, the same for both versions of the site. */
export const buildLegalMetadata = async (
  name: LegalPageName
): Promise<Metadata> => {
  const t = await getTranslations(`legal.${name}`);

  return {
    // `pageTitle` already carries the brand, so opt out of the root
    // "%s | GIPITI" template instead of rendering "… - GIPITI | GIPITI".
    title: { absolute: t("pageTitle") },
    description: t("pageDescription"),
    alternates: { canonical: canonicalUrl(`/legal/${name}`) },
  };
};
