import type { ReactElement } from "react";

import { toJsonLdString } from "@/lib/marketing/json-ld";

type JsonLd = { "@type": string };

export const JsonLdScripts = ({
  items,
}: {
  items: readonly JsonLd[];
}): ReactElement => (
  <>
    {items.map((item) => (
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{ __html: toJsonLdString(item) }}
        key={item["@type"]}
        type="application/ld+json"
      />
    ))}
  </>
);
