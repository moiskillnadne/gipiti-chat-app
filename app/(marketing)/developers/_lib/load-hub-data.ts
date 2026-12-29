import type { DevelopersGuide } from "@/components/developers/developers-guides";
import type { FeaturedPriceRow } from "@/components/developers/developers-pricing";
import {
  buildCurlSnippet,
  buildSdkSnippet,
} from "@/lib/api-docs/code-snippets";
import { formatMoneyOrDash } from "@/lib/billing/format-money";
import { getAllPublishedPosts } from "@/lib/blog/posts";
import { DEVELOPERS_BLOG_CATEGORY } from "@/lib/blog/schema";
import { FEATURED_PRICE_MODEL_IDS } from "@/lib/marketing/developers-content";
import {
  pickFeaturedModels,
  pickSampleModelId,
} from "@/lib/marketing/developers-prices";
import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";

import { loadPublicPrices } from "./load-public-prices";

export type HubData = {
  baseUrl: string;
  curlSnippet: string;
  sdkSnippet: string;
  /** Empty when the prices could not be read. */
  priceRows: FeaturedPriceRow[];
  guides: DevelopersGuide[];
};

/** What both versions of `/developers` compute before they draw. */
export const loadHubData = async (): Promise<HubData> => {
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

  return {
    baseUrl,
    curlSnippet: buildCurlSnippet(baseUrl, sampleModelId),
    sdkSnippet: buildSdkSnippet(baseUrl, sampleModelId),
    priceRows,
    guides,
  };
};
