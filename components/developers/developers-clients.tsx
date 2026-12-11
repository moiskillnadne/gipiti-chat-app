import { developersClientsSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

export const DevelopersClients = () => (
  <DevelopersSection
    id="developers-clients"
    isNarrow
    title={developersClientsSection.title}
  >
    <p className="mb-3 text-lg text-zinc-300 leading-relaxed">
      {developersClientsSection.text}
    </p>
    <p className="text-zinc-400 leading-relaxed">
      {developersClientsSection.note}
    </p>
  </DevelopersSection>
);
