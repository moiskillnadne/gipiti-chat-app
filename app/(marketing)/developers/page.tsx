import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DevelopersClients } from "@/components/developers/developers-clients";
import { DevelopersCode } from "@/components/developers/developers-code";
import { DevelopersCta } from "@/components/developers/developers-cta";
import { DevelopersDifferences } from "@/components/developers/developers-differences";
import { DevelopersFaq } from "@/components/developers/developers-faq";
import { DevelopersGuides } from "@/components/developers/developers-guides";
import { DevelopersHero } from "@/components/developers/developers-hero";
import { DevelopersPricing } from "@/components/developers/developers-pricing";
import { DevelopersSteps } from "@/components/developers/developers-steps";
import { DevelopersUnsupported } from "@/components/developers/developers-unsupported";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { IS_DEVELOPERS_SECTION_ENABLED } from "@/lib/marketing/developers-config";
import { buildDevelopersFaqJsonLd } from "@/lib/marketing/developers-json-ld";
import { toJsonLdString } from "@/lib/marketing/json-ld";

import { hubBreadcrumbJsonLd, hubMetadata } from "./_lib/developers-page-meta";
import { loadHubData } from "./_lib/load-hub-data";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = hubMetadata;

export default async function DevelopersPage() {
  if (!IS_DEVELOPERS_SECTION_ENABLED) {
    notFound();
  }

  const { curlSnippet, sdkSnippet, priceRows, guides } = await loadHubData();

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(hubBreadcrumbJsonLd),
        }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildDevelopersFaqJsonLd()),
        }}
        type="application/ld+json"
      />

      <div className="min-h-screen bg-zinc-950">
        <LandingNav />
        <main className="pt-20">
          <DevelopersHero />
          <DevelopersSteps />
          <DevelopersCode curlSnippet={curlSnippet} sdkSnippet={sdkSnippet} />
          <DevelopersPricing rows={priceRows} />
          <DevelopersDifferences />
          <DevelopersClients />
          <DevelopersGuides guides={guides} />
          <DevelopersUnsupported />
          <DevelopersFaq />
          <DevelopersCta />
        </main>
        <LandingFooter />
      </div>
    </>
  );
}
