import { developersFaqItems } from "./developers-content";

const SITE_URL = "https://gipiti.ru";

type Crumb = { name: string; path: string };

/** BreadcrumbList: the home page first, then the given crumbs. */
export const buildBreadcrumbJsonLd = (crumbs: readonly Crumb[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [{ name: "Главная", path: "" }, ...crumbs].map(
    (crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${SITE_URL}${crumb.path}`,
    })
  ),
});

/** FAQPage from the same items the page renders. */
export const buildDevelopersFaqJsonLd = () => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: developersFaqItems.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
});
