import { TrackedLink } from "@/components/analytics/tracked-link";
import { landingRegisterLink } from "@/lib/marketing/landing-nav-links";
import { modelsCtaContent } from "@/lib/marketing/models-page-content";

export const ModelsCta = () => (
  <section className="px-4 py-16" data-section="cta">
    <div className="mx-auto max-w-6xl">
      <div className="relative overflow-hidden rounded-3xl border border-purple-500/35 px-6 pt-16 pb-14 text-center sm:px-12">
        <div
          aria-hidden="true"
          className="-inset-[40%] pointer-events-none absolute bg-[radial-gradient(ellipse_at_50%_0%,rgba(168,85,247,0.22),transparent_55%)]"
        />
        <div className="relative">
          <h2 className="mb-3 font-bold text-3xl text-white tracking-tight md:text-4xl">
            {modelsCtaContent.title}
          </h2>
          <p className="mx-auto mb-7 max-w-lg text-lg text-zinc-400 leading-relaxed">
            {modelsCtaContent.lead}
          </p>
          <TrackedLink
            className="inline-flex items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 px-8 py-4 font-semibold text-lg text-white shadow-indigo-500/30 shadow-lg transition-shadow hover:shadow-indigo-500/40 hover:shadow-xl"
            href="/register"
            placement="models_cta"
            prefetch={false}
          >
            {landingRegisterLink.label}
          </TrackedLink>
          <p className="mt-5 text-sm text-zinc-500">{modelsCtaContent.note}</p>
        </div>
      </div>
    </div>
  </section>
);
