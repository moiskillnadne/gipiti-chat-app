/** JSON-LD of the pages under /models, in both of their versions. */

import type { ModelLanding } from "./model-landings/types";
import {
  type CatalogSection,
  catalogModels,
  getModelsByCategory,
} from "./models-catalog";

export const catalogBreadcrumbJsonLd = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    {
      "@type": "ListItem",
      position: 1,
      name: "Главная",
      item: "https://gipiti.ru",
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Модели",
      item: "https://gipiti.ru/models",
    },
  ],
};

export const catalogModelsJsonLd = {
  "@context": "https://schema.org",
  "@type": "ItemList",
  name: "AI-модели в GIPITI",
  numberOfItems: catalogModels.length,
  itemListElement: catalogModels.map((model, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: model.name,
    description: model.description,
  })),
};

export const buildSectionBreadcrumbJsonLd = (section: CatalogSection) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    {
      "@type": "ListItem",
      position: 1,
      name: "Главная",
      item: "https://gipiti.ru",
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Модели",
      item: "https://gipiti.ru/models",
    },
    {
      "@type": "ListItem",
      position: 3,
      name: section.categoryLabel,
      item: `https://gipiti.ru/models/${section.slug}`,
    },
  ],
});

export const buildSectionModelsJsonLd = (section: CatalogSection) => {
  const models = getModelsByCategory(section.id);

  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: section.heading,
    numberOfItems: models.length,
    itemListElement: models.map((model, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: model.name,
      description: model.description,
    })),
  };
};

export const buildLandingBreadcrumbJsonLd = (landing: ModelLanding) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    {
      "@type": "ListItem",
      position: 1,
      name: "Главная",
      item: "https://gipiti.ru",
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Модели",
      item: "https://gipiti.ru/models",
    },
    {
      "@type": "ListItem",
      position: 3,
      name: landing.name,
      item: `https://gipiti.ru/models/${landing.slug}`,
    },
  ],
});

export const buildLandingFaqJsonLd = (landing: ModelLanding) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: landing.faq.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
});
