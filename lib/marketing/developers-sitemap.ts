import type { MetadataRoute } from "next";

/** The developers pages are listed only once the section is launched. */
export const getDevelopersSitemapEntries = (
  baseUrl: string,
  isEnabled: boolean
): MetadataRoute.Sitemap =>
  isEnabled
    ? [
        {
          url: `${baseUrl}/developers`,
          changeFrequency: "weekly",
          priority: 0.9,
        },
        {
          url: `${baseUrl}/developers/docs`,
          changeFrequency: "weekly",
          priority: 0.8,
        },
      ]
    : [];
