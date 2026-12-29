/**
 * Structured data of the home page, shared by both of its versions. Each page
 * adds its own FAQPage, built from the questions it shows.
 */

import {
  type HomeFaqItem,
  NEW_USER_BONUS_SHORT_RU,
} from "@/lib/marketing/landing-content";
import {
  catalogModelCountFloor,
  catalogProviderCount,
} from "@/lib/marketing/models-catalog";

// Derived from the catalog so the homepage count cannot drift between releases.
const MODEL_REACH = [
  `${catalogModelCountFloor}+ AI-моделям`,
  `от ${catalogProviderCount} провайдеров`,
].join(" ");

export const softwareApplicationJsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "GIPITI",
  alternateName: ["Гипити", "гипити", "Джипити", "джипити"],
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description: `AI-чат платформа с доступом к ${MODEL_REACH}`,
  url: "https://gipiti.ru",
  inLanguage: "ru",
  offers: {
    "@type": "Offer",
    price: "999",
    priceCurrency: "RUB",
    availability: "https://schema.org/InStock",
  },
  featureList: [
    "Доступ к GPT-6",
    "Доступ к Gemini 3.1 Pro",
    "Доступ к Claude Opus 5.6",
    "Доступ к Grok 4.7",
    "Доступ к Flux и Recraft",
    "Генерация изображений",
    "Генерация видео",
    "Генерация кода",
    "Анализ документов",
    "Поиск в интернете",
    NEW_USER_BONUS_SHORT_RU,
  ],
};

// WebSite + Organization graph. The `alternateName` aliases tell search engines
// that the Cyrillic spellings «Джипити» (how GIPITI is read aloud) and «Гипити»
// are the same brand as the Latin "GIPITI".
// TODO: add real social profile URLs to Organization.sameAs (VK, Telegram, etc.)
// once available — co-occurrence there reinforces the brand-alias association.
export const siteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://gipiti.ru/#website",
      name: "GIPITI",
      alternateName: [
        "Гипити",
        "гипити",
        "ГИПИТИ",
        "Джипити",
        "джипити",
        "Gipiti",
        "GIPITI чат",
      ],
      url: "https://gipiti.ru",
      inLanguage: "ru",
      publisher: { "@id": "https://gipiti.ru/#organization" },
    },
    {
      "@type": "Organization",
      "@id": "https://gipiti.ru/#organization",
      name: "GIPITI",
      alternateName: ["Гипити", "гипити", "Джипити", "джипити"],
      url: "https://gipiti.ru",
      logo: "https://gipiti.ru/icon.png",
    },
  ],
};

/** FAQPage structured data must say what the visible answers say. */
export const buildFaqJsonLd = (items: readonly HomeFaqItem[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: items.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
});
