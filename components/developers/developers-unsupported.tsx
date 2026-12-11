import { developersUnsupportedSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

export const DevelopersUnsupported = () => (
  <DevelopersSection
    id="developers-unsupported"
    isNarrow
    title={developersUnsupportedSection.title}
  >
    <ul className="list-disc space-y-3 pl-5 text-zinc-300 leading-relaxed marker:text-zinc-600">
      {developersUnsupportedSection.items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </DevelopersSection>
);
