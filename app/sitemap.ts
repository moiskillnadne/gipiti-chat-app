import type { MetadataRoute } from "next";
import { getAppRelease } from "@/lib/app-release/get-app-release";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { getSitemapEntries } from "@/lib/blog/posts";
import { IS_DEVELOPERS_SECTION_ENABLED } from "@/lib/marketing/developers-config";
import { getDevelopersSitemapEntries } from "@/lib/marketing/developers-sitemap";
import { modelLandings } from "@/lib/marketing/model-landings";
import { getLatestLandingDate } from "@/lib/marketing/model-sitemap-dates";
import {
  catalogModels,
  catalogSections,
  getModelsByCategory,
} from "@/lib/marketing/models-catalog";
import { taskLandings } from "@/lib/marketing/task-landings";
import { isAppPageOnForEveryone } from "@/server/flags";

/** The flag may be turned without a deploy. */
export const revalidate = 3600;

/** Listed only once everyone can open it. */
const getAppPageEntries = async (
  baseUrl: string
): Promise<MetadataRoute.Sitemap> => {
  const release = getAppRelease();
  if (!(release && (await isAppPageOnForEveryone()))) {
    return [];
  }

  return [
    {
      url: `${baseUrl}/app`,
      lastModified: new Date(release.date),
      changeFrequency: "monthly",
      priority: 0.6,
    },
  ];
};

/** `{ lastModified }` for a page with a known date, nothing for the others. */
const toLastModified = (date: string | undefined): { lastModified?: Date } =>
  date ? { lastModified: new Date(date) } : {};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://gipiti.ru";

  const blogPosts = await getSitemapEntries();
  // The article pages are always indexable; the `/blog` list URL is only listed
  // once the index page is launched.
  const blogIndexEntry: MetadataRoute.Sitemap = IS_BLOG_INDEX_ENABLED
    ? [
        {
          url: `${baseUrl}/blog`,
          changeFrequency: "daily",
          priority: 0.7,
        },
      ]
    : [];
  const blogEntries: MetadataRoute.Sitemap = [
    ...blogIndexEntry,
    ...blogPosts.map((post) => ({
      url: `${baseUrl}/blog/${post.slug}`,
      lastModified: new Date(post.date),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];

  return [
    {
      url: baseUrl,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/models`,
      ...toLastModified(getLatestLandingDate(catalogModels)),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...catalogSections.map((section) => ({
      url: `${baseUrl}/models/${section.slug}`,
      ...toLastModified(getLatestLandingDate(getModelsByCategory(section.id))),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...modelLandings.map((landing) => ({
      url: `${baseUrl}/models/${landing.slug}`,
      lastModified: new Date(landing.updatedAt),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...taskLandings.map((landing) => ({
      url: `${baseUrl}${landing.path}`,
      lastModified: new Date(landing.updatedAt),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...(await getAppPageEntries(baseUrl)),
    ...getDevelopersSitemapEntries(baseUrl, IS_DEVELOPERS_SECTION_ENABLED),
    {
      url: `${baseUrl}/account-deletion`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal/offer`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal/privacy`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/legal/requisites`,
      changeFrequency: "yearly",
      priority: 0.2,
    },
    {
      url: `${baseUrl}/legal/support`,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    ...blogEntries,
  ];
}
