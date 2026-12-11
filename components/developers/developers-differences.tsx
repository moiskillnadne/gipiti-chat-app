import { developersDifferencesSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

export const DevelopersDifferences = () => (
  <DevelopersSection
    id="developers-differences"
    title={developersDifferencesSection.title}
  >
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {developersDifferencesSection.cards.map((card) => (
        <article
          className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6"
          key={card.title}
        >
          <h3 className="mb-2 font-semibold text-lg text-white">
            {card.title}
          </h3>
          <p className="text-sm text-zinc-400 leading-relaxed">{card.text}</p>
        </article>
      ))}
    </div>
  </DevelopersSection>
);
