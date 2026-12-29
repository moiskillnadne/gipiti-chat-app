import type { Metadata } from "next";
import type { ReactElement } from "react";

import { SectionViews } from "@/components/analytics/section-views";
import { LandingExposure } from "@/components/experiments/landing-exposure";
import { LandingGuards } from "@/components/experiments/landing-guards";
import { DevelopersLine } from "@/components/landing-v2/developers-line";
import { FaqSection } from "@/components/landing-v2/faq-section";
import { FinalSection } from "@/components/landing-v2/final-section";
import { Hero } from "@/components/landing-v2/hero";
import { LandingFooter } from "@/components/landing-v2/landing-footer";
import { LandingHeader } from "@/components/landing-v2/landing-header";
import { ModelsSection } from "@/components/landing-v2/models-section";
import { MoreSection } from "@/components/landing-v2/more-section";
import { PriceSection } from "@/components/landing-v2/price-section";
import { PromptProvider } from "@/components/landing-v2/prompt-context";
import { RussiaSection } from "@/components/landing-v2/russia-section";
import shared from "@/components/landing-v2/shared.module.css";
import { TasksSection } from "@/components/landing-v2/tasks-section";
import {
  buildFaqJsonLd,
  siteJsonLd,
  softwareApplicationJsonLd,
} from "@/lib/marketing/home-json-ld";
import { homeMetadata } from "@/lib/marketing/home-metadata";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { landingV2Faq } from "@/lib/marketing/landing-v2-content";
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
      <div className={shared.page} id="top">
        <PromptProvider>
          <LandingHeader />
          <main>
            <Hero />
            <DevelopersLine />
            <RussiaSection prices={getChargeExamplePrices(usdRubRate)} />
            <TasksSection />
            <MoreSection />
            <ModelsSection />
            <PriceSection items={calculatorItems} />
            <FaqSection />
            <FinalSection />
          </main>
          <LandingFooter />
        </PromptProvider>
      </div>
      <SectionViews page="home_v2" />
      <LandingExposure variant="new" />
      <LandingGuards />
    </>
  );
}
