import { withCron } from "@/server/cron/with-cron";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { runLifecycleEmails } from "@/server/modules/lifecycle-emails/run-lifecycle-emails";

/** Sending stops at `RUN_DEADLINE_MS`, well before this. */
export const maxDuration = 300;

/** GIPITI's letters after a confirmed address, every 10 minutes. */
export const GET = withCron({
  name: "lifecycle-emails",
  failureMessage: "Lifecycle emails cron failed",
  // A failed query's values may hold addresses: only the name and code.
  describeFailure: describeErrorSafely,
  run: runLifecycleEmails,
});
