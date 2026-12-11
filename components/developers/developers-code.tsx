import { developersCodeSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

type DevelopersCodeProps = {
  curlSnippet: string;
  sdkSnippet: string;
};

const CodeBlock = ({ title, code }: { title: string; code: string }) => (
  <figure className="min-w-0 rounded-2xl border border-zinc-800 bg-zinc-900/50">
    <figcaption className="border-zinc-800 border-b px-5 py-3 font-medium text-sm text-zinc-300">
      {title}
    </figcaption>
    <pre className="overflow-x-auto p-5 text-[13px] text-zinc-200 leading-relaxed">
      <code translate="no">{code}</code>
    </pre>
  </figure>
);

/** The two samples are built by the page, because they need the base URL. */
export const DevelopersCode = ({
  curlSnippet,
  sdkSnippet,
}: DevelopersCodeProps) => (
  <DevelopersSection
    id="developers-code"
    lede={developersCodeSection.lede}
    title={developersCodeSection.title}
  >
    <div className="grid gap-6 lg:grid-cols-2">
      <CodeBlock code={curlSnippet} title={developersCodeSection.curlTitle} />
      <CodeBlock code={sdkSnippet} title={developersCodeSection.sdkTitle} />
    </div>
  </DevelopersSection>
);
