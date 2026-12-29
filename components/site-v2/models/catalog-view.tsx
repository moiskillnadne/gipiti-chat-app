import Link from "next/link";
import type { ReactElement } from "react";

import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { ChipLink, ChipRow } from "@/components/site-v2/chips";
import { CtaBand } from "@/components/site-v2/cta-band";
import { PageHeading, SectionHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import { SitePage } from "@/components/site-v2/site-page";
import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import { landingRegisterLink } from "@/lib/marketing/landing-nav-links";
import {
  type CatalogSection,
  catalogSections,
  getModelsByCategory,
  pluralizeModels,
} from "@/lib/marketing/models-catalog";
import {
  modelsCatalogContent,
  modelsCrumb,
  modelsCtaContent,
} from "@/lib/marketing/models-page-content";

import styles from "./catalog.module.css";
import { CatalogSearch } from "./catalog-search";
import { HeroActions } from "./hero-actions";
import { ModelCards, ModelRows } from "./model-list";

const ROOT_ID = "model-catalog";

/** Shows every item when there is no script to press the button with. */
const NO_SCRIPT_CSS = "[data-collapsible] > li { display: block !important; }";

const CatalogBlock = ({
  section,
}: {
  section: CatalogSection;
}): ReactElement => {
  const models = getModelsByCategory(section.id);
  const isVisual = section.id === "images" || section.id === "video";

  return (
    <section
      className={`${shared.wrap} ${styles.block}`}
      data-model-section
      data-section={`catalog_${section.id}`}
      id={section.id}
    >
      <SectionHeading
        aside={pluralizeModels(models.length)}
        title={section.heading}
      />
      <p className={styles.intro}>{section.intro}</p>
      {isVisual ? (
        <ModelCards models={models} />
      ) : (
        <ModelRows initial={8} models={models} />
      )}
      <Link
        className={`${shared.textLink} ${styles.all}`}
        href={`/models/${section.slug}`}
        prefetch={false}
      >
        {modelsCatalogContent.allInSection} →
      </Link>
    </section>
  );
};

export const CatalogView = (): ReactElement => (
  <SitePage>
    <noscript>
      <style>{NO_SCRIPT_CSS}</style>
    </noscript>
    <Breadcrumbs items={[{ label: modelsCrumb }]} />
    <div className={styles.root} id={ROOT_ID}>
      <div className={`${shared.wrap} ${styles.head}`} data-section="hero">
        <div>
          <p className={styles.badge}>{modelsCatalogContent.badge}</p>
          <PageHeading
            isUnderBreadcrumbs
            lead={modelsCatalogContent.lead}
            title={
              <>
                <span>{modelsCatalogContent.h1Top}</span>
                <br />
                <span>{modelsCatalogContent.h1Gradient}</span>
              </>
            }
          />
          <HeroActions placement="models_hero" />
        </div>
        <div>
          <CatalogSearch rootId={ROOT_ID} />
          <p className={styles.note}>{NEW_USER_BONUS_SHORT_RU}</p>
        </div>
      </div>
      <nav
        aria-label={modelsCatalogContent.sectionsNavLabel}
        className={styles.filters}
      >
        <div className={shared.wrap}>
          <ChipRow>
            {catalogSections.map((section) => (
              <ChipLink href={`#${section.id}`} key={section.id}>
                {section.categoryLabel}
              </ChipLink>
            ))}
          </ChipRow>
        </div>
      </nav>
      {catalogSections.map((section) => (
        <CatalogBlock key={section.id} section={section} />
      ))}
    </div>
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
);
