import { TrackedLink } from "@/components/analytics/tracked-link";
import { landingRegisterLink } from "@/lib/marketing/landing-nav-links";

import type { ModelLanding } from "@/lib/marketing/model-landings/types";
import {
  modelLandingContent,
  modelsCtaContent,
} from "@/lib/marketing/models-page-content";
import { accentClasses } from "./accent-styles";

export const ModelLandingCta = ({ landing }: { landing: ModelLanding }) => {
  const accent = accentClasses[landing.accent];

  return (
    <section className="px-4 py-16" data-section="cta">
      <div className="mx-auto max-w-6xl">
        <div
          className={`relative overflow-hidden rounded-3xl border px-6 pt-16 pb-14 text-center sm:px-12 ${accent.ctaBorder}`}
        >
          <div
            aria-hidden="true"
            className={`-inset-[40%] pointer-events-none absolute ${accent.ctaGlow}`}
          />
          <div className="relative">
            <h2 className="mb-3 font-bold text-3xl text-white tracking-tight md:text-4xl">
              {modelLandingContent.ctaTitle(landing.name)}
            </h2>
            <p className="mx-auto mb-7 max-w-lg text-lg text-zinc-400 leading-relaxed">
              {modelLandingContent.ctaLead}
            </p>
            <TrackedLink
              className={`inline-flex items-center justify-center rounded-full px-8 py-4 font-semibold text-lg text-white shadow-lg transition-shadow hover:shadow-xl ${accent.primaryButton}`}
              href="/register"
              placement="model_landing_cta"
              prefetch={false}
            >
              {landingRegisterLink.label}
            </TrackedLink>
            <p className="mt-5 text-sm text-zinc-500">
              {modelsCtaContent.note}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
