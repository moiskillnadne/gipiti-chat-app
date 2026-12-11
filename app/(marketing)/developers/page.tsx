import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatMoneyOrDash } from "@/app/subscription/_lib/format-money";
import { DevelopersClients } from "@/components/developers/developers-clients";
import { DevelopersCode } from "@/components/developers/developers-code";
import { DevelopersCta } from "@/components/developers/developers-cta";
import { DevelopersDifferences } from "@/components/developers/developers-differences";
import { DevelopersFaq } from "@/components/developers/developers-faq";
import { DevelopersGuides } from "@/components/developers/developers-guides";
import { DevelopersHero } from "@/components/developers/developers-hero";
import {
  DevelopersPricing,
  type FeaturedPriceRow,
} from "@/components/developers/developers-pricing";
import { DevelopersSteps } from "@/components/developers/developers-steps";
import { DevelopersUnsupported } from "@/components/developers/developers-unsupported";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import {
  buildCurlSnippet,
  buildSdkSnippet,
} from "@/lib/api-docs/code-snippets";
import { getAllPublishedPosts } from "@/lib/blog/posts";
import { DEVELOPERS_BLOG_CATEGORY } from "@/lib/blog/schema";
import { IS_DEVELOPERS_SECTION_ENABLED } from "@/lib/marketing/developers-config";
import {
  developersMetadata,
  FEATURED_PRICE_MODEL_IDS,
} from "@/lib/marketing/developers-content";
import {
  buildBreadcrumbJsonLd,
  buildDevelopersFaqJsonLd,
} from "@/lib/marketing/developers-json-ld";
import {
  pickFeaturedModels,
  pickSampleModelId,
} from "@/lib/marketing/developers-prices";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";

import { loadPublicPrices } from "./_lib/load-public-prices";

export const dynamic = "force-static";
export const revalidate = 3600;

const canonicalUrl = `https://gipiti.ru${developersMetadata.path}`;

export const metadata: Metadata = {
  title: { absolute: developersMetadata.title },
  description: developersMetadata.description,
  alternates: { canonical: canonicalUrl },
  openGraph: {
    type: "website",
    title: developersMetadata.title,
    description: developersMetadata.description,
    url: canonicalUrl,
    images: [DEFAULT_OG_IMAGE],
  },
};

const breadcrumbJsonLd = buildBreadcrumbJsonLd([
  { name: developersMetadata.breadcrumbName, path: developersMetadata.path },
]);

export default async function DevelopersPage() {
  if (!IS_DEVELOPERS_SECTION_ENABLED) {
    notFound();
  }

  const [prices, posts] = await Promise.all([
    loadPublicPrices(),
    getAllPublishedPosts(),
  ]);
  const baseUrl = getPublicApiBaseUrl();
  const sampleModelId = pickSampleModelId(
    prices?.models ?? null,
    FEATURED_PRICE_MODEL_IDS
  );
  const priceRows: FeaturedPriceRow[] = prices
    ? pickFeaturedModels(prices.models, FEATURED_PRICE_MODEL_IDS).map(
        (model) => ({
          id: model.id,
          name: model.name,
          inputText: formatMoneyOrDash(
            model.inputPricePerMillion,
            prices.minorUnits
          ),
          outputText: formatMoneyOrDash(
            model.outputPricePerMillion,
            prices.minorUnits
          ),
        })
      )
    : [];
  const guides = posts
    .filter((post) => post.frontmatter.category === DEVELOPERS_BLOG_CATEGORY)
    .map((post) => ({
      slug: post.slug,
      title: post.frontmatter.title,
      description: post.frontmatter.description,
    }));

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{ __html: toJsonLdString(breadcrumbJsonLd) }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildDevelopersFaqJsonLd()),
        }}
        type="application/ld+json"
      />

      <div className="min-h-screen bg-zinc-950">
        <LandingNav />
        <main className="pt-20">
          <DevelopersHero />
          <DevelopersSteps />
          <DevelopersCode
            curlSnippet={buildCurlSnippet(baseUrl, sampleModelId)}
            sdkSnippet={buildSdkSnippet(baseUrl, sampleModelId)}
          />
          <DevelopersPricing rows={priceRows} />
          <DevelopersDifferences />
          <DevelopersClients />
          <DevelopersGuides guides={guides} />
          <DevelopersUnsupported />
          <DevelopersFaq />
          <DevelopersCta />
        </main>
        <LandingFooter />
      </div>
    </>
  );
}
