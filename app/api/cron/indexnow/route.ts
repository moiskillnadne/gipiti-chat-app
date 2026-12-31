import sitemap from "@/app/sitemap";
import { CronFailureError, withCron } from "@/server/cron/with-cron";
import { IndexNowRejectedError } from "@/server/integrations/indexnow/client";
import { submitRecentPages } from "@/server/modules/indexnow/submit-recent-pages";

/**
 * Daily: tells Yandex about the pages of the sitemap that changed lately. A
 * refused submission answers 500 and alerts.
 */
const submitChangedPages = async (): Promise<object> => {
  try {
    return await submitRecentPages(await sitemap(), new Date());
  } catch (error) {
    if (error instanceof IndexNowRejectedError) {
      throw new CronFailureError("indexnow_rejected", { status: error.status });
    }
    throw error;
  }
};

export const GET = withCron({
  name: "indexnow",
  failureMessage: "IndexNow submission failed",
  run: submitChangedPages,
});
