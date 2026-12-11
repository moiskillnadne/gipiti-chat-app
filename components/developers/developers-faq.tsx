import {
  developersFaqItems,
  developersFaqTitle,
} from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

/** Native `<details>`: opens without client JavaScript and stays readable to crawlers. */
export const DevelopersFaq = () => (
  <DevelopersSection id="developers-faq" isNarrow title={developersFaqTitle}>
    <div className="space-y-4">
      {developersFaqItems.map((item) => (
        <details
          className="group rounded-2xl border border-zinc-800 bg-zinc-900/50 open:border-indigo-500/30"
          key={item.question}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5 font-medium text-white [&::-webkit-details-marker]:hidden">
            {item.question}
            <span
              aria-hidden="true"
              className="text-zinc-400 transition-transform group-open:rotate-180"
            >
              ▾
            </span>
          </summary>
          <p className="px-6 pb-5 text-sm text-zinc-400 leading-relaxed">
            {item.answer}
          </p>
        </details>
      ))}
    </div>
  </DevelopersSection>
);
