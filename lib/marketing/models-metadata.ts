/** Metadata of the pages under /models, in both of their versions. */

import type { Metadata } from "next";

import { DEFAULT_OG_IMAGE, getLandingOgImage } from "@/lib/seo/open-graph";

import { getModelLandingBySlug, modelLandings } from "./model-landings";
import { catalogSections, getSectionBySlug } from "./models-catalog";

export const modelsCatalogMetadata: Metadata = {
  title: {
    absolute: "Все AI-модели в одном чате — GPT, Claude, Gemini, Grok | GIPITI",
  },
  description:
    "Каталог моделей GIPITI: GPT-6.3 Astra, Claude Opus 5.6, Gemini Helium, Grok 4.7, Nano Banana 3, Kling 4.5, Veo 3.1 и другие. Текст, изображения, видео и код — без VPN, оплата российскими картами.",
  alternates: { canonical: "https://gipiti.ru/models" },
  openGraph: {
    type: "website",
    title: "Все AI-модели в одном чате — GIPITI",
    description:
      "GPT, Claude, Gemini, Grok и модели генерации изображений и видео — в одной подписке, без VPN.",
    url: "https://gipiti.ru/models",
    images: [DEFAULT_OG_IMAGE],
  },
};

/** One segment serves category pages and per-model landings. */
export const buildModelSlugParams = (): { slug: string }[] => [
  ...catalogSections.map((section) => ({ slug: section.slug })),
  ...modelLandings.map((landing) => ({ slug: landing.slug })),
];

export const buildModelSlugMetadata = (slug: string): Metadata => {
  const section = getSectionBySlug(slug);
  if (section) {
    const canonicalUrl = `https://gipiti.ru/models/${section.slug}`;

    return {
      title: { absolute: section.typePage.metaTitle },
      description: section.typePage.metaDescription,
      alternates: { canonical: canonicalUrl },
      openGraph: {
        type: "website",
        title: section.typePage.metaTitle,
        description: section.typePage.metaDescription,
        url: canonicalUrl,
        images: [DEFAULT_OG_IMAGE],
      },
    };
  }

  const landing = getModelLandingBySlug(slug);
  if (landing) {
    const canonicalUrl = `https://gipiti.ru/models/${landing.slug}`;

    return {
      title: { absolute: landing.metaTitle },
      description: landing.metaDescription,
      alternates: { canonical: canonicalUrl },
      openGraph: {
        type: "website",
        title: landing.metaTitle,
        description: landing.metaDescription,
        url: canonicalUrl,
        images: [getLandingOgImage(landing)],
      },
    };
  }

  return {};
};
