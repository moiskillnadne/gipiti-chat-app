import type { Metadata } from "next";

import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { ModelsAnchorNav } from "@/components/models/models-anchor-nav";
import { ModelsCatalogSections } from "@/components/models/models-catalog-sections";
import { ModelsCta } from "@/components/models/models-cta";
import { ModelsHero } from "@/components/models/models-hero";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import {
  catalogBreadcrumbJsonLd as breadcrumbJsonLd,
  catalogModelsJsonLd as modelsJsonLd,
} from "@/lib/marketing/models-json-ld";
import { modelsCatalogMetadata } from "@/lib/marketing/models-metadata";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = modelsCatalogMetadata;

export default function ModelsCatalogPage() {
  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{ __html: toJsonLdString(breadcrumbJsonLd) }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{ __html: toJsonLdString(modelsJsonLd) }}
        type="application/ld+json"
      />

      <div className="min-h-screen bg-zinc-950">
        <LandingNav />
        <main className="pt-20">
          <ModelsHero />
          <ModelsAnchorNav />
          <ModelsCatalogSections />
          <ModelsCta />
        </main>
        <LandingFooter />
      </div>
    </>
  );
}
