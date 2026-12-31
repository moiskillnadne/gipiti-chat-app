import { and, eq, isNull, lte, or } from "drizzle-orm";

import { withCron } from "@/server/cron/with-cron";
import { db } from "@/server/db/connection";
import { paymentIntent } from "@/server/db/schema";
import { isProductionDeployment } from "@/server/env";
import {
  type SweepDeletedAccountsResult,
  sweepDeletedAccounts,
} from "@/server/modules/account-deletion/sweep-deleted-accounts";
import { checkAnalyticsVolume } from "@/server/modules/analytics/check-analytics-volume";
import { cleanupAnalyticsEvents } from "@/server/modules/analytics/cleanup-analytics-events";
import { deleteExpiredSignInAttempts } from "@/server/modules/auth/external/queries/delete-expired-sign-in-attempts";
import {
  type DeletedAuthRecords,
  deleteDeadAuthRecords,
} from "@/server/modules/auth/queries/auth-sessions";
import {
  type CleanupStaleUploadsResult,
  cleanupStaleUploads,
} from "@/server/modules/uploads/cleanup-stale-uploads";
import {
  type DeleteQueuedBlobsResult,
  deleteQueuedBlobs,
} from "@/server/modules/uploads/delete-queued-blobs";
import { deleteVoiceSessionsCreatedBefore } from "@/server/modules/voice/queries/delete-old-voice-sessions";
import { VOICE_SESSION_RETENTION_DAYS } from "@/server/modules/voice/voice-config";

const LOG_PREFIX = "[Cron:CleanupPaymentIntents]";

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** How long an intent that never became a payment is kept before deletion. */
const UNPAID_INTENT_RETENTION_DAYS = 30;

/**
 * Mark pending intents past their `expiresAt` as expired. One statement, so a
 * pay webhook that settles the intent in the meantime is never overwritten:
 * the `pending` condition is re-checked on the row the update locks.
 */
const expireOverduePendingIntents = async (now: Date): Promise<number> => {
  const expiredIntents = await db
    .update(paymentIntent)
    .set({ status: "expired", updatedAt: now })
    .where(
      and(
        eq(paymentIntent.status, "pending"),
        lte(paymentIntent.expiresAt, now)
      )
    )
    .returning({ id: paymentIntent.id });

  return expiredIntents.length;
};

/**
 * Delete intents that never became a payment and were created before the
 * retention cutoff. An intent is deleted only when all of these hold:
 *
 * - it carries no payment transaction id. The refund webhook matches a refund
 *   to its payment by `externalTransactionId`, and a failed renewal charge can
 *   flip a paid subscription intent to `failed`, so such a row is kept
 *   whatever its status;
 * - its status is `failed`, or `expired` with no `failureReason`. A failure
 *   reason on an expired intent means the pay webhook charged an amount that
 *   did not match the intent: it recorded the mismatch, credited nothing and
 *   left the intent pending. That row is the only database record of a
 *   payment that needs manual reconciliation, so it is kept. A `failed`
 *   intent's reason is just the decline reason.
 *
 * `succeeded` intents are never deleted (refunds are matched against them),
 * nor are `pending` / `processing` ones, which may still receive a webhook.
 */
const deleteStaleUnpaidIntents = async (now: Date): Promise<number> => {
  const retentionCutoff = new Date(
    now.getTime() - UNPAID_INTENT_RETENTION_DAYS * MILLISECONDS_PER_DAY
  );

  const isDeclined = eq(paymentIntent.status, "failed");
  const isExpiredWithoutPaymentProblem = and(
    eq(paymentIntent.status, "expired"),
    isNull(paymentIntent.failureReason)
  );

  const deletedIntents = await db
    .delete(paymentIntent)
    .where(
      and(
        or(isDeclined, isExpiredWithoutPaymentProblem),
        isNull(paymentIntent.externalTransactionId),
        lte(paymentIntent.createdAt, retentionCutoff)
      )
    )
    .returning({ id: paymentIntent.id });

  return deletedIntents.length;
};

/**
 * Deletes dead API sessions and refresh tokens. A failure is logged under
 * its own name and answered as null: the payment-intent cleanup has already
 * been committed by then, and its counts must still be reported.
 */
const deleteDeadAuthRecordsSafely = async (
  now: Date
): Promise<DeletedAuthRecords | null> => {
  try {
    const deletedAuthRecords = await deleteDeadAuthRecords(now);

    console.log(
      `${LOG_PREFIX} Deleted ${deletedAuthRecords.sessions} dead API sessions and ${deletedAuthRecords.refreshTokens} unused expired refresh tokens`
    );

    return deletedAuthRecords;
  } catch (error) {
    console.error(`${LOG_PREFIX} API session cleanup failed:`, error);
    return null;
  }
};

/**
 * Deletes unfinished uploads with their blobs: `pending` ones after an hour,
 * `rejected` ones after a day.
 * Like the session cleanup it reports its own failure and answers null.
 */
const cleanupStaleUploadsSafely = async (
  now: Date
): Promise<CleanupStaleUploadsResult | null> => {
  try {
    const cleanup = await cleanupStaleUploads(now);

    console.log(
      `${LOG_PREFIX} Deleted ${cleanup.deleted} stale uploads, left ${cleanup.skipped} for the next run`
    );

    return cleanup;
  } catch (error) {
    console.error(`${LOG_PREFIX} Upload cleanup failed:`, error);
    return null;
  }
};

/**
 * What of the queue is worth an alert: not an ordinary retry, only rows given
 * up, a store that refuses everything, or a step that threw.
 */
const countAlertableDeletions = (
  result: DeleteQueuedBlobsResult | null
): number => {
  if (!result) {
    return isProductionDeployment ? 1 : 0;
  }

  return result.isStoreDown ? result.failedCount : result.givenUpCount;
};

/**
 * Deletes the queued files of deleted chats and projects; reported alike. On
 * production only: a preview has a copy of production's rows and may hold the
 * same store token, so its queue names files production still shows.
 */
const deleteQueuedBlobsSafely = async (
  now: Date
): Promise<DeleteQueuedBlobsResult | null> => {
  if (!isProductionDeployment) {
    console.log(`${LOG_PREFIX} Not production: queued files are left alone`);
    return null;
  }

  try {
    const result = await deleteQueuedBlobs(now);

    console.log(
      `${LOG_PREFIX} Deleted ${result.deletedCount} queued files, kept ${result.keptCount}, failed ${result.failedCount}`
    );

    return result;
  } catch (error) {
    console.error(`${LOG_PREFIX} Queued file deletion failed:`, error);
    return null;
  }
};

const MS_PER_DAY = 86_400_000;

/**
 * Deletes voice dictation sessions older than the retention period; only the
 * budget of the current day reads them. Like the others it reports its own
 * failure and answers null.
 */
const deleteOldVoiceSessionsSafely = async (
  now: Date
): Promise<number | null> => {
  try {
    const deleted = await deleteVoiceSessionsCreatedBefore(
      new Date(now.getTime() - VOICE_SESSION_RETENTION_DAYS * MS_PER_DAY)
    );

    console.log(`${LOG_PREFIX} Deleted ${deleted} old voice sessions`);

    return deleted;
  } catch (error) {
    console.error(`${LOG_PREFIX} Voice session cleanup failed:`, error);
    return null;
  }
};

/**
 * Deletes analytics events older than 12 months. Reports its own failure and
 * answers null.
 */
const cleanupAnalyticsEventsSafely = async (
  now: Date
): Promise<number | null> => {
  try {
    const deleted = await cleanupAnalyticsEvents(now);

    console.log(`${LOG_PREFIX} Deleted ${deleted} old analytics events`);

    return deleted;
  } catch (error) {
    console.error(`${LOG_PREFIX} Analytics event cleanup failed:`, error);
    return null;
  }
};

/**
 * Counts the analytics events of the last day and alerts on a flood. Reports
 * its own failure and answers null.
 */
const checkAnalyticsVolumeSafely = async (
  now: Date
): Promise<number | null> => {
  try {
    return await checkAnalyticsVolume(now);
  } catch (error) {
    console.error(`${LOG_PREFIX} Analytics volume check failed:`, error);
    return null;
  }
};

/**
 * Deletes expired sign-in attempts (trips to Yandex ID or VK ID and first
 * password requests). Reports its own failure and answers null.
 */
const deleteExpiredSignInAttemptsSafely = async (
  now: Date
): Promise<number | null> => {
  try {
    const deleted = await deleteExpiredSignInAttempts(now);

    console.log(`${LOG_PREFIX} Deleted ${deleted} expired sign-in attempts`);

    return deleted;
  } catch (error) {
    console.error(`${LOG_PREFIX} Sign-in attempt cleanup failed:`, error);
    return null;
  }
};

/**
 * Takes what was saved for a deleted account after its deletion. Reports its
 * own failure and answers null.
 */
const sweepDeletedAccountsSafely = async (
  now: Date
): Promise<SweepDeletedAccountsResult | null> => {
  try {
    return await sweepDeletedAccounts(now);
  } catch (error) {
    console.error(`${LOG_PREFIX} Deleted account sweep failed:`, error);
    return null;
  }
};

const cleanupPaymentIntents = async (): Promise<object> => {
  const now = new Date();

  const expired = await expireOverduePendingIntents(now);
  const deleted = await deleteStaleUnpaidIntents(now);
  const deletedAuthRecords = await deleteDeadAuthRecordsSafely(now);
  const staleUploads = await cleanupStaleUploadsSafely(now);
  const deletedVoiceSessions = await deleteOldVoiceSessionsSafely(now);
  const deletedAccounts = await sweepDeletedAccountsSafely(now);
  const queuedBlobs = await deleteQueuedBlobsSafely(now);
  const deletedAnalyticsEvents = await cleanupAnalyticsEventsSafely(now);
  const analyticsEventsLastDay = await checkAnalyticsVolumeSafely(now);
  const deletedSignInAttempts = await deleteExpiredSignInAttemptsSafely(now);
  const failedCount =
    [
      deletedAuthRecords,
      staleUploads,
      deletedVoiceSessions,
      deletedAnalyticsEvents,
      analyticsEventsLastDay,
      deletedSignInAttempts,
      deletedAccounts,
    ].filter((result) => result === null).length +
    (deletedAccounts?.failedCount ?? 0) +
    countAlertableDeletions(queuedBlobs);

  console.log(
    `${LOG_PREFIX} Marked ${expired} overdue pending intents as expired, deleted ${deleted} unpaid expired or failed intents older than ${UNPAID_INTENT_RETENTION_DAYS} days`
  );

  return {
    expired,
    deleted,
    deletedAuthSessions: deletedAuthRecords?.sessions ?? null,
    deletedRefreshTokens: deletedAuthRecords?.refreshTokens ?? null,
    deletedUploads: staleUploads?.deleted ?? null,
    skippedUploads: staleUploads?.skipped ?? null,
    deletedVoiceSessions,
    deletedAnalyticsEvents,
    analyticsEventsLastDay,
    deletedSignInAttempts,
    sweptAccounts: deletedAccounts?.sweptCount ?? null,
    deletedFiles: queuedBlobs?.deletedCount ?? null,
    failedFileDeletions: queuedBlobs?.failedCount ?? null,
    ...(failedCount > 0 ? { failedCount } : {}),
    timestamp: now.toISOString(),
    message: `Marked ${expired} payment intents as expired. Deleted ${deleted} old payment intents.`,
  };
};

/**
 * Payment-intent housekeeping, scheduled hourly in `vercel.json`: expires
 * pending intents past their deadline, then deletes failed and expired ones
 * older than the retention period that record neither a payment nor a payment
 * problem (the exact rule is on `deleteStaleUnpaidIntents`). Succeeded intents
 * are never deleted.
 *
 * It also deletes dead API sessions and refresh tokens
 * (`deleteDeadAuthRecords`): housekeeping of the same kind, not worth a
 * schedule of its own. That part reports its own failure and never turns the
 * answer about payment intents into an error.
 *
 * Third housekeeping job: uploads that never finished (`pending`, `rejected`)
 * are deleted with their stored files: `pending` ones an hour after they were
 * made, `rejected` ones a day after. A `ready`
 * upload is never deleted here. Reported the same way.
 *
 * Fourth: voice dictation sessions older than 30 days are deleted. Reported
 * the same way.
 *
 * Fifth: the files of deleted chats, messages, projects and project files are
 * taken from the `BlobDeletion` queue (`deleteQueuedBlobs`).
 *
 * Sixth: analytics events older than 12 months are deleted in batches, and an
 * ops alert is raised when the last 24 hours brought more than 200 000.
 *
 * Seventh: expired `SignInAttempt` rows are deleted. Reported the same way.
 *
 * Eighth: what was saved for an account deleted in the last 48 hours is
 * deleted again (`sweepDeletedAccounts`), before the queued files.
 */
export const GET = withCron({
  name: "cleanup-payment-intents",
  failureMessage: "Payment intent cleanup failed",
  run: cleanupPaymentIntents,
});
