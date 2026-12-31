/** Metadata and JSON-LD of the landings by task. */

import type { Metadata } from "next";

import { DEFAULT_OG_IMAGE, type OpenGraphImage } from "@/lib/seo/open-graph";
import { SITE_URL } from "@/lib/seo/site";

import type { TaskLanding } from "./task-landings/types";

/** The render beside the heading, else the site card. */
const getTaskOgImage = ({ heroMedia }: TaskLanding): OpenGraphImage => {
  if (heroMedia.kind === "slides") {
    return DEFAULT_OG_IMAGE;
  }
  const { src, width, height, alt } =
    heroMedia.kind === "pair"
      ? heroMedia.pair.result.sample
      : heroMedia.result.sample;

  return { url: `${SITE_URL}${src}`, width, height, alt };
};

export const buildTaskMetadata = (landing: TaskLanding): Metadata => {
  const url = `${SITE_URL}${landing.path}`;

  return {
    title: { absolute: landing.metaTitle },
    description: landing.metaDescription,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      locale: "ru_RU",
      siteName: "GIPITI",
      title: landing.metaTitle,
      description: landing.metaDescription,
      url,
      images: [getTaskOgImage(landing)],
    },
    twitter: {
      card: "summary_large_image",
      title: landing.metaTitle,
      description: landing.metaDescription,
    },
  };
};

export const buildTaskBreadcrumbJsonLd = (landing: TaskLanding) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Главная", item: SITE_URL },
    {
      "@type": "ListItem",
      position: 2,
      name: landing.name,
      item: `${SITE_URL}${landing.path}`,
    },
  ],
});

export const buildTaskFaqJsonLd = (landing: TaskLanding) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: landing.faq.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
});
