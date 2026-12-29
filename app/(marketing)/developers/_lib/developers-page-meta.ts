import type { Metadata } from "next";

import {
  developersDocsMetadata,
  developersMetadata,
} from "@/lib/marketing/developers-content";
import { buildBreadcrumbJsonLd } from "@/lib/marketing/developers-json-ld";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";

/** What a search engine reads, the same for both versions of the two pages. */
const buildPageMetadata = ({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata => {
  const canonicalUrl = `https://gipiti.ru${path}`;

  return {
    title: { absolute: title },
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: "website",
      title,
      description,
      url: canonicalUrl,
      images: [DEFAULT_OG_IMAGE],
    },
  };
};

export const hubMetadata = buildPageMetadata(developersMetadata);

export const docsMetadata = buildPageMetadata(developersDocsMetadata);

const hubCrumb = {
  name: developersMetadata.breadcrumbName,
  path: developersMetadata.path,
};

export const hubBreadcrumbJsonLd = buildBreadcrumbJsonLd([hubCrumb]);

export const docsBreadcrumbJsonLd = buildBreadcrumbJsonLd([
  hubCrumb,
  {
    name: developersDocsMetadata.breadcrumbName,
    path: developersDocsMetadata.path,
  },
]);
