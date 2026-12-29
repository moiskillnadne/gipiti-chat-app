import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import {
  hubBreadcrumbJsonLd,
  hubMetadata,
} from "@/app/(marketing)/developers/_lib/developers-page-meta";
import { loadHubData } from "@/app/(marketing)/developers/_lib/load-hub-data";
import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { CtaBand } from "@/components/site-v2/cta-band";
import styles from "@/components/site-v2/developers/developers.module.css";
import {
  DevelopersClients,
  DevelopersDifferences,
  DevelopersGuides,
  DevelopersUnsupported,
} from "@/components/site-v2/developers/developers-details";
import { DevelopersHero } from "@/components/site-v2/developers/developers-hero";
import { DevelopersPricing } from "@/components/site-v2/developers/developers-pricing";
import { DevelopersSteps } from "@/components/site-v2/developers/developers-steps";
import { FaqSection } from "@/components/site-v2/faq-section";
import shared from "@/components/site-v2/shared.module.css";
import { SitePage } from "@/components/site-v2/site-page";
import { toFaqQuestionId } from "@/lib/experiments/analytics-page-id";
import { IS_DEVELOPERS_SECTION_ENABLED } from "@/lib/marketing/developers-config";
import {
  developersCtaSection,
  developersFaqItems,
  developersFaqTitle,
  developersMetadata,
} from "@/lib/marketing/developers-content";
import { buildDevelopersFaqJsonLd } from "@/lib/marketing/developers-json-ld";
import { toJsonLdString } from "@/lib/marketing/json-ld";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = hubMetadata;

const jsonLdByName = {
  breadcrumbs: hubBreadcrumbJsonLd,
  faq: buildDevelopersFaqJsonLd(),
};

const faqEntries = developersFaqItems.map((item, position) => ({
  id: toFaqQuestionId(position),
  ...item,
}));

export default async function SiteV2DevelopersPage(): Promise<ReactElement> {
  if (!IS_DEVELOPERS_SECTION_ENABLED) {
    notFound();
  }

  const { baseUrl, curlSnippet, sdkSnippet, priceRows, guides } =
    await loadHubData();

  return (
    <>
      {Object.entries(jsonLdByName).map(([name, jsonLd]) => (
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
          dangerouslySetInnerHTML={{ __html: toJsonLdString(jsonLd) }}
          key={name}
          type="application/ld+json"
        />
      ))}
      <SitePage>
        <Breadcrumbs items={[{ label: developersMetadata.breadcrumbName }]} />
        <DevelopersHero
          baseUrl={baseUrl}
          curlSnippet={curlSnippet}
          sdkSnippet={sdkSnippet}
        />
        <DevelopersSteps />
        <DevelopersPricing rows={priceRows} />
        <DevelopersDifferences />
        <DevelopersClients />
        <DevelopersGuides guides={guides} />
        <DevelopersUnsupported />
        <FaqSection
          items={faqEntries}
          title={developersFaqTitle}
          trackingPage="developers_v2"
        />
        <div className={`${shared.wrap} ${styles.closing}`}>
          <CtaBand
            action={{
              label: developersCtaSection.primaryAction.label,
              href: developersCtaSection.primaryAction.href,
              placement: "developers_cta",
            }}
            lead={developersCtaSection.text}
            secondary={developersCtaSection.secondaryAction}
            title={developersCtaSection.title}
          />
        </div>
      </SitePage>
    </>
  );
}
