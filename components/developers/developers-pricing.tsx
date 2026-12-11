import Link from "next/link";

import { developersPricingSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

/** One example price, already formatted by the page. */
export type FeaturedPriceRow = {
  id: string;
  name: string;
  inputText: string;
  outputText: string;
};

type DevelopersPricingProps = {
  /** Empty when the prices could not be read: the table is then not shown. */
  rows: readonly FeaturedPriceRow[];
};

const { columns } = developersPricingSection;

export const DevelopersPricing = ({ rows }: DevelopersPricingProps) => (
  <DevelopersSection
    id="developers-pricing"
    isNarrow
    lede={developersPricingSection.text}
    title={developersPricingSection.title}
  >
    {rows.length > 0 ? (
      <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            {developersPricingSection.caption}
          </caption>
          <thead className="border-zinc-800 border-b text-zinc-400">
            <tr>
              <th className="px-5 py-3 font-medium" scope="col">
                {columns.model}
              </th>
              <th className="px-5 py-3 text-right font-medium" scope="col">
                {columns.input}
              </th>
              <th className="px-5 py-3 text-right font-medium" scope="col">
                {columns.output}
              </th>
            </tr>
          </thead>
          <tbody className="text-zinc-200">
            {rows.map((row) => (
              <tr className="border-zinc-800 border-t" key={row.id}>
                <th className="px-5 py-3 font-medium" scope="row">
                  {row.name}
                </th>
                <td className="px-5 py-3 text-right tabular-nums">
                  {row.inputText}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">
                  {row.outputText}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : null}
    <p className="mt-4 text-sm text-zinc-500 leading-relaxed">
      {developersPricingSection.note}
    </p>
    <Link
      className="mt-3 inline-flex text-indigo-400 transition-colors hover:text-indigo-300"
      href={developersPricingSection.allModelsLink.href}
    >
      {developersPricingSection.allModelsLink.label}
    </Link>
  </DevelopersSection>
);
