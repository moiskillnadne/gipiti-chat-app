import Link from "next/link";
import { TrackedLink } from "@/components/analytics/tracked-link";

import { developersCtaSection } from "@/lib/marketing/developers-content";

export const DevelopersCta = () => (
  <section className="px-4 py-16" data-section="cta">
    <div className="mx-auto max-w-6xl">
      <div className="relative overflow-hidden rounded-3xl border border-purple-500/35 px-6 pt-16 pb-14 text-center sm:px-12">
        <div
          aria-hidden="true"
          className="-inset-[40%] pointer-events-none absolute bg-[radial-gradient(ellipse_at_50%_0%,rgba(168,85,247,0.22),transparent_55%)]"
        />
        <div className="relative">
          <h2 className="mb-3 font-bold text-3xl text-white tracking-tight md:text-4xl">
            {developersCtaSection.title}
          </h2>
          <p className="mx-auto mb-7 max-w-lg text-lg text-zinc-400 leading-relaxed">
            {developersCtaSection.text}
          </p>
          <div className="flex flex-col items-center justify-center gap-3.5 sm:flex-row">
            <TrackedLink
              className="inline-flex items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 px-8 py-4 font-semibold text-lg text-white shadow-indigo-500/30 shadow-lg transition-shadow hover:shadow-indigo-500/40 hover:shadow-xl"
              href={developersCtaSection.primaryAction.href}
              placement="developers_cta"
              prefetch={false}
            >
              {developersCtaSection.primaryAction.label}
            </TrackedLink>
            <Link
              className="inline-flex items-center justify-center rounded-full border border-zinc-700 px-7 py-4 font-medium text-base text-zinc-200 transition-colors hover:border-zinc-500"
              href={developersCtaSection.secondaryAction.href}
            >
              {developersCtaSection.secondaryAction.label}
            </Link>
          </div>
        </div>
      </div>
    </div>
  </section>
);
