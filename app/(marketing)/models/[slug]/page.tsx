import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { ModelLandingView } from "@/components/models/landing/model-landing-view";
import { ModelCard } from "@/components/models/model-card";
import { ModelsCategoryGuide } from "@/components/models/models-category-guide";
import { ModelsCta } from "@/components/models/models-cta";
import { ModelsTypeCrossLinks } from "@/components/models/models-type-cross-links";
import { ModelsTypeHero } from "@/components/models/models-type-hero";
import { getCategoryGuide } from "@/lib/marketing/category-guides";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { getModelLandingBySlug } from "@/lib/marketing/model-landings";
import type { ModelLanding } from "@/lib/marketing/model-landings/types";
import {
  type CatalogSection,
  getModelsByCategory,
  getSectionBySlug,
} from "@/lib/marketing/models-catalog";
import {
  buildLandingBreadcrumbJsonLd,
  buildLandingFaqJsonLd,
  buildSectionBreadcrumbJsonLd,
  buildSectionModelsJsonLd,
} from "@/lib/marketing/models-json-ld";
import {
  buildModelSlugMetadata,
  buildModelSlugParams,
} from "@/lib/marketing/models-metadata";

export const dynamic = "force-static";
export const revalidate = 3600;
export const dynamicParams = false;

type ModelsSlugPageProps = {
  params: Promise<{ slug: string }>;
};

/**
 * One dynamic segment serves both page kinds under /models/{slug}:
 * category pages (slug from `catalogSections`) and per-model landing
 * pages (slug from `modelLandings`).
 */
export const generateStaticParams = buildModelSlugParams;

export const generateMetadata = async ({
  params,
}: ModelsSlugPageProps): Promise<Metadata> => {
  const { slug } = await params;

  return buildModelSlugMetadata(slug);
};

const ModelsCategoryPage = ({ section }: { section: CatalogSection }) => {
  const models = getModelsByCategory(section.id);
  const guide = getCategoryGuide(section.id);

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildSectionBreadcrumbJsonLd(section)),
        }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildSectionModelsJsonLd(section)),
        }}
        type="application/ld+json"
      />

      <div className="min-h-screen bg-zinc-950">
        <LandingNav />
        <main className="pt-20">
          <ModelsTypeHero modelCount={models.length} section={section} />
          <div
            className="mx-auto max-w-6xl px-4 pt-10 pb-6"
            data-section="catalog"
          >
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {models.map((model) => (
                <ModelCard key={model.modelId} model={model} />
              ))}
            </div>
          </div>
          {guide ? <ModelsCategoryGuide guide={guide} /> : null}
          <ModelsTypeCrossLinks currentCategory={section.id} />
          <ModelsCta />
        </main>
        <LandingFooter />
      </div>
    </>
  );
};

const ModelLandingPage = ({ landing }: { landing: ModelLanding }) => (
  <>
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
      dangerouslySetInnerHTML={{
        __html: toJsonLdString(buildLandingBreadcrumbJsonLd(landing)),
      }}
      type="application/ld+json"
    />
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
      dangerouslySetInnerHTML={{
        __html: toJsonLdString(buildLandingFaqJsonLd(landing)),
      }}
      type="application/ld+json"
    />

    <ModelLandingView landing={landing} />
  </>
);

export default async function ModelsSlugPage({ params }: ModelsSlugPageProps) {
  const { slug } = await params;

  const section = getSectionBySlug(slug);
  if (section) {
    return <ModelsCategoryPage section={section} />;
  }

  const landing = getModelLandingBySlug(slug);
  if (landing) {
    return <ModelLandingPage landing={landing} />;
  }

  notFound();
}
