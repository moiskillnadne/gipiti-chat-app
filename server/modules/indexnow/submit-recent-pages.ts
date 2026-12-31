import { isProductionDeployment } from "@/server/env";
import {
  INDEXNOW_KEY_PENDING_STATUS,
  submitToIndexNow,
} from "@/server/integrations/indexnow/client";

/** The part of a sitemap entry that decides whether a page is submitted. */
export type SitemapPage = {
  url: string;
  lastModified?: string | Date;
};

export type IndexNowRun = {
  /** `key_pending`: taken, but Yandex has not checked the key yet. */
  outcome: "submitted" | "key_pending" | "nothing_new" | "not_production";
  submittedCount: number;
};

/**
 * In whole UTC calendar days: a page dated D is sent by the runs of D to D+3.
 * Nothing records what was already sent, so it is sent by each of them (up to
 * four times). That is accepted: it needs no table, and one missed run loses
 * nothing.
 */
const RECENT_WINDOW_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

const toUtcDay = (date: Date): number => Math.floor(date.getTime() / DAY_MS);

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
      const ageDays = toUtcDay(now) - toUtcDay(new Date(lastModified));
      return ageDays >= 0 && ageDays <= RECENT_WINDOW_DAYS;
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

  const status = await submitToIndexNow(urls);
  // The one trace of the answer: a key that stays unchecked shows only here.
  console.log("[indexnow] accepted", { status, submittedCount: urls.length });

  return {
    outcome:
      status === INDEXNOW_KEY_PENDING_STATUS ? "key_pending" : "submitted",
    submittedCount: urls.length,
  };
};
