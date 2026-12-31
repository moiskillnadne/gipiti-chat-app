import { isProductionDeployment } from "@/server/env";
import { submitToIndexNow } from "@/server/integrations/indexnow/client";

/** The part of a sitemap entry that decides whether a page is submitted. */
export type SitemapPage = {
  url: string;
  lastModified?: string | Date;
};

export type IndexNowRun = {
  outcome: "submitted" | "nothing_new" | "not_production";
  submittedCount: number;
};

/**
 * Nothing records what was already sent, so a changed page is sent again by
 * each daily run inside this window (about three times). That is accepted: it
 * needs no table, and one missed run loses nothing.
 */
const RECENT_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The pages changed within the window. A page without a date is never taken,
 * and one dated ahead waits for its day.
 */
export const selectRecentlyModifiedUrls = (
  pages: readonly SitemapPage[],
  now: Date
): string[] =>
  pages
    .filter(({ lastModified }) => {
      if (!lastModified) {
        return false;
      }
      const age = now.getTime() - new Date(lastModified).getTime();
      return age >= 0 && age <= RECENT_WINDOW_MS;
    })
    .map((page) => page.url);

/** Submits the recently changed pages. A preview submits nothing. */
export const submitRecentPages = async (
  pages: readonly SitemapPage[],
  now: Date
): Promise<IndexNowRun> => {
  if (!isProductionDeployment) {
    return { outcome: "not_production", submittedCount: 0 };
  }

  const urls = selectRecentlyModifiedUrls(pages, now);
  if (urls.length === 0) {
    return { outcome: "nothing_new", submittedCount: 0 };
  }

  await submitToIndexNow(urls);

  return { outcome: "submitted", submittedCount: urls.length };
};
