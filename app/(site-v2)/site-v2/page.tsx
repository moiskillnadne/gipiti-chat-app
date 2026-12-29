import type { Metadata } from "next";
import type { ReactElement } from "react";

import { SectionViews } from "@/components/analytics/section-views";
import { DevelopersLine } from "@/components/landing-v2/developers-line";
import { Hero } from "@/components/landing-v2/hero";
import { ModelsSection } from "@/components/landing-v2/models-section";
import { MoreSection } from "@/components/landing-v2/more-section";
import { PriceSection } from "@/components/landing-v2/price-section";
import { PromptProvider } from "@/components/landing-v2/prompt-context";
import { RussiaSection } from "@/components/landing-v2/russia-section";
import { TasksSection } from "@/components/landing-v2/tasks-section";
import { FaqSection } from "@/components/site-v2/faq-section";
import { FinalCall } from "@/components/site-v2/final-call";
import { SitePage } from "@/components/site-v2/site-page";
import {
  buildFaqJsonLd,
  siteJsonLd,
  softwareApplicationJsonLd,
} from "@/lib/marketing/home-json-ld";
import { homeMetadata } from "@/lib/marketing/home-metadata";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import {
  landingV2Faq,
  landingV2Final,
  landingV2Header,
} from "@/lib/marketing/landing-v2-content";
import {
  getCalculatorItems,
  getChargeExamplePrices,
} from "@/lib/marketing/landing-v2-prices";

import { loadUsdRubRate } from "./_lib/load-usd-rub-rate";

export const revalidate = 3600;

export const metadata: Metadata = homeMetadata;

const jsonLdByName = {
  application: softwareApplicationJsonLd,
  site: siteJsonLd,
  // Built from the questions this page shows: the two must match.
  faq: buildFaqJsonLd(landingV2Faq.items),
};

export default async function LandingV2Page(): Promise<ReactElement> {
  const usdRubRate = await loadUsdRubRate();
  const calculatorItems = getCalculatorItems(usdRubRate);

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
      <PromptProvider>
        <SitePage
          brandHref="#top"
          links={landingV2Header.links}
          pricingHref="#pricing"
        >
          <Hero />
          <DevelopersLine />
          <RussiaSection prices={getChargeExamplePrices(usdRubRate)} />
          <TasksSection />
          <MoreSection />
          <ModelsSection />
          <PriceSection items={calculatorItems} />
          <FaqSection
            items={landingV2Faq.items}
            title={landingV2Faq.title}
            trackingPage="home_v2"
          />
          <FinalCall
            action={{
              label: landingV2Final.action,
              placement: "landing_cta",
            }}
            lead={landingV2Final.lead}
            title={landingV2Final.title}
          />
        </SitePage>
      </PromptProvider>
      <SectionViews page="home_v2" />
    </>
  );
}
