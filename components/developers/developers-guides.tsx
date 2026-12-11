import Link from "next/link";

import { developersGuidesSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

export type DevelopersGuide = {
  slug: string;
  title: string;
  description: string;
};

type DevelopersGuidesProps = { guides: readonly DevelopersGuide[] };

/** Blog posts of the developers category. Not rendered while there are none. */
export const DevelopersGuides = ({ guides }: DevelopersGuidesProps) => {
  if (guides.length === 0) {
    return null;
  }

  return (
    <DevelopersSection
      id="developers-guides"
      title={developersGuidesSection.title}
    >
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {guides.map((guide) => (
          <Link
            className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 transition-colors hover:border-indigo-500/40"
            href={`/blog/${guide.slug}`}
            key={guide.slug}
          >
            <h3 className="mb-2 font-semibold text-lg text-white">
              {guide.title}
            </h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {guide.description}
            </p>
          </Link>
        ))}
      </div>
    </DevelopersSection>
  );
};
