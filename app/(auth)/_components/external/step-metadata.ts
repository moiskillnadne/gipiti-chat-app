import type { Metadata } from "next";

import { getTranslations } from "@/lib/i18n/translate";

/** The title of a finishing page, the same in both versions. */
export const buildStepMetadata = async (
  key: "code" | "email"
): Promise<Metadata> => {
  const t = await getTranslations(`auth.external.${key}`);

  return { title: t("title"), robots: { index: false, follow: false } };
};
