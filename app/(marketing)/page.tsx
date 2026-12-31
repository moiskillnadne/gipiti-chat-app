import type { Metadata } from "next";

import { BenefitsSection } from "@/components/landing/benefits-section";
import { CtaSection } from "@/components/landing/cta-section";
import { DemoShowcaseSection } from "@/components/landing/demo-showcase-section";
import { FaqSection } from "@/components/landing/faq-section";
import { FeaturesSection } from "@/components/landing/features-section";
import { HeroSection } from "@/components/landing/hero-section";
import { HowItWorksSection } from "@/components/landing/how-it-works-section";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { PainPointsSection } from "@/components/landing/pain-points-section";
import { PricingSection } from "@/components/landing/pricing-section";
import { TrustBar } from "@/components/landing/trust-bar";
import {
  siteJsonLd,
  softwareApplicationJsonLd,
} from "@/lib/marketing/home-json-ld";
import { homeMetadata } from "@/lib/marketing/home-metadata";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { homeFaqItems } from "@/lib/marketing/landing-content";

export const metadata: Metadata = homeMetadata;

// Built from the same source as the rendered accordion (`FaqSection`). Google
// requires FAQPage structured data to match the visible answers, so this must
// never be a hand-maintained paraphrase — it drifted before, and the grant
// amounts inside the answers now come from the billing constants.
const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: homeFaqItems.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

export default function LandingPage() {
  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(softwareApplicationJsonLd),
        }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(siteJsonLd),
        }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(faqJsonLd),
        }}
        type="application/ld+json"
      />

      <div className="min-h-screen bg-zinc-950">
        <LandingNav />
        <HeroSection />
        <PainPointsSection />
        <BenefitsSection />
        <TrustBar />
        <FeaturesSection />
        <DemoShowcaseSection />
        <HowItWorksSection />
        <PricingSection />
        <FaqSection />
        <CtaSection />
        <LandingFooter />
      </div>
    </>
  );
}
