import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadHubData } from "@/app/(marketing)/developers/_lib/load-hub-data";
import { DEVELOPERS_BLOG_CATEGORY } from "@/lib/blog/schema";
import { FEATURED_PRICE_MODEL_IDS } from "@/lib/marketing/developers-content";

const loadPublicPrices = vi.hoisted(() => vi.fn());
const getAllPublishedPosts = vi.hoisted(() => vi.fn());

vi.mock("@/app/(marketing)/developers/_lib/load-public-prices", () => ({
  loadPublicPrices,
}));
vi.mock("@/lib/blog/posts", () => ({ getAllPublishedPosts }));

const toPost = (slug: string, category: string) => ({
  slug,
  frontmatter: { category, title: slug, description: `about ${slug}` },
});

describe("loadHubData", () => {
  beforeEach(() => {
    loadPublicPrices.mockResolvedValue(null);
    getAllPublishedPosts.mockResolvedValue([]);
  });

  it("keeps the page working when the prices cannot be read", async () => {
    const data = await loadHubData();

    expect(data.priceRows).toEqual([]);
    expect(data.curlSnippet).toContain(FEATURED_PRICE_MODEL_IDS[0]);
    expect(data.sdkSnippet).toContain(data.baseUrl);
  });

  it("lists only the posts for developers", async () => {
    getAllPublishedPosts.mockResolvedValue([
      toPost("guide", DEVELOPERS_BLOG_CATEGORY),
      toPost("other", "Другое"),
    ]);

    const { guides } = await loadHubData();

    expect(guides).toEqual([
      { slug: "guide", title: "guide", description: "about guide" },
    ]);
  });
});
