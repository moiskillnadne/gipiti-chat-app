import Link from "next/link";
import type { ReactElement } from "react";

import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { CtaBand } from "@/components/site-v2/cta-band";
import { PageHeading, SectionHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import { SitePage } from "@/components/site-v2/site-page";
import { getCategoryGuide } from "@/lib/marketing/category-guides";
import { landingRegisterLink } from "@/lib/marketing/landing-nav-links";
import {
  type CatalogSection,
  catalogSections,
  getModelsByCategory,
  pluralizeModels,
} from "@/lib/marketing/models-catalog";
import {
  buildSectionBreadcrumbJsonLd,
  buildSectionModelsJsonLd,
} from "@/lib/marketing/models-json-ld";
import {
  modelsCatalogContent,
  modelsCrumb,
  modelsCtaContent,
} from "@/lib/marketing/models-page-content";

import styles from "./catalog.module.css";
import { CategoryGuideSection } from "./category-guide";
import { HeroActions } from "./hero-actions";
import { JsonLdScripts } from "./json-ld-scripts";
import { ModelRows } from "./model-list";
import { NoScriptExpand } from "./noscript-expand";
import { Showcase } from "./showcase";

const OtherSections = ({
  current,
}: {
  current: CatalogSection["id"];
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="related"
  >
    <SectionHeading title={modelsCatalogContent.otherSections} />
    <ul className={styles.others}>
      {catalogSections
        .filter((section) => section.id !== current)
        .map((section) => (
          <li key={section.id}>
            <Link href={`/models/${section.slug}`} prefetch={false}>
              <h3>{section.heading}</h3>
              <span>
                {pluralizeModels(getModelsByCategory(section.id).length)}
              </span>
            </Link>
          </li>
        ))}
    </ul>
  </section>
);

export const CategoryView = ({
  section,
}: {
  section: CatalogSection;
}): ReactElement => {
  const models = getModelsByCategory(section.id);
  const guide = getCategoryGuide(section.id);

  return (
    <>
      <JsonLdScripts
        items={[
          buildSectionBreadcrumbJsonLd(section),
          buildSectionModelsJsonLd(section),
        ]}
      />
      <SitePage>
        <NoScriptExpand />
        <Breadcrumbs
          items={[
            { label: modelsCrumb, href: "/models" },
            { label: section.categoryLabel },
          ]}
        />
        <div className={shared.wrap} data-section="hero">
          <p className={styles.badge}>
            {modelsCatalogContent.sectionBadge(models.length)}
          </p>
          <PageHeading
            isUnderBreadcrumbs
            lead={section.typePage.sub}
            title={
              <>
                <span>{section.typePage.h1Top}</span>
                <br />
                <span>{section.typePage.h1Gradient}</span>
              </>
            }
          />
          <HeroActions placement="models_type_hero" />
        </div>
        <Showcase models={models} />
        <section
          className={`${shared.wrap} ${shared.section}`}
          data-section="catalog"
        >
          <SectionHeading title={section.heading} />
          <ModelRows initial={12} models={models} />
        </section>
        {guide ? <CategoryGuideSection guide={guide} /> : null}
        <OtherSections current={section.id} />
        <div className={`${shared.wrap} ${styles.end}`}>
          <CtaBand
            action={{
              label: landingRegisterLink.label,
              placement: "models_cta",
            }}
            lead={modelsCtaContent.lead}
            note={modelsCtaContent.note}
            title={modelsCtaContent.title}
          />
        </div>
      </SitePage>
    </>
  );
};
