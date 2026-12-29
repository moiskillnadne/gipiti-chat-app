import type { ReactElement } from "react";

import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { FaqSection } from "@/components/site-v2/faq-section";
import { FinalCall } from "@/components/site-v2/final-call";
import { SitePage } from "@/components/site-v2/site-page";
import { landingRegisterLink } from "@/lib/marketing/landing-nav-links";
import type { ModelLanding } from "@/lib/marketing/model-landings/types";
import {
  buildLandingBreadcrumbJsonLd,
  buildLandingFaqJsonLd,
} from "@/lib/marketing/models-json-ld";
import {
  modelLandingContent,
  modelsCrumb,
  modelsCtaContent,
} from "@/lib/marketing/models-page-content";

import { JsonLdScripts } from "../json-ld-scripts";
import { Benefits, Steps } from "./benefits-and-steps";
import { Examples } from "./examples";
import { LandingHero } from "./landing-hero";
import { OtherModels } from "./other-models";

export const LandingView = ({
  landing,
}: {
  landing: ModelLanding;
}): ReactElement => (
  <>
    <JsonLdScripts
      items={[
        buildLandingBreadcrumbJsonLd(landing),
        buildLandingFaqJsonLd(landing),
      ]}
    />
    <SitePage>
      <Breadcrumbs
        items={[
          { label: modelsCrumb, href: "/models" },
          { label: landing.name },
        ]}
      />
      <LandingHero landing={landing} />
      <Examples landing={landing} />
      <Benefits landing={landing} />
      <Steps landing={landing} />
      <FaqSection
        items={landing.faq.map((item) => ({ id: item.question, ...item }))}
        title={modelLandingContent.faqTitle(landing.name)}
      />
      <OtherModels chips={landing.otherModels} />
      <FinalCall
        action={{
          label: landingRegisterLink.label,
          placement: "model_landing_cta",
        }}
        lead={modelLandingContent.ctaLead}
        note={modelsCtaContent.note}
        title={modelLandingContent.ctaTitle(landing.name)}
      />
    </SitePage>
  </>
);
