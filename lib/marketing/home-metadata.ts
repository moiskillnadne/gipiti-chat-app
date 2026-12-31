import type { Metadata } from "next";

import { NEW_USER_BONUS_UP_TO_RU } from "@/lib/marketing/landing-content";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";

export const HOME_TITLE =
  "GIPITI (Джипити) — ChatGPT и нейросети на русском без VPN";

export const HOME_DESCRIPTION = `Джипити на русском онлайн, без VPN: ChatGPT, Gemini, Claude и Grok. Начать можно бесплатно — ${NEW_USER_BONUS_UP_TO_RU} бонусов, карта не нужна.`;

/** Title, description and canonical of the home page, in both of its versions. */
export const homeMetadata: Metadata = {
  title: {
    absolute: HOME_TITLE,
  },
  description: HOME_DESCRIPTION,
  alternates: {
    canonical: "https://gipiti.ru",
  },
  openGraph: {
    type: "website",
    locale: "ru_RU",
    siteName: "GIPITI",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: "https://gipiti.ru",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
  },
};
