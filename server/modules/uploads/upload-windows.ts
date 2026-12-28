const MILLISECONDS_PER_MINUTE = 60 * 1000;

/** How long the client has to send the bytes: the token's lifetime. */
export const UPLOAD_TOKEN_LIFETIME_MS = 15 * MILLISECONDS_PER_MINUTE;

/**
 * How long after it was made an upload can still be completed. Longer than
 * the token, so a client whose answer was lost can retry after the token ran
 * out.
 *
 * MUST stay smaller than `STALE_PENDING_UPLOAD_AGE_MS`: the cron deletes a
 * `pending` upload older than that, and a `complete` that is still in flight
 * (at most 45 seconds) must never overlap the deletion of its own row.
 */
export const UPLOAD_COMPLETION_WINDOW_MS = 45 * MILLISECONDS_PER_MINUTE;

/** The cron deletes a `pending` upload (and its blobs) after this long. */
export const STALE_PENDING_UPLOAD_AGE_MS = 60 * MILLISECONDS_PER_MINUTE;

/** The cron deletes a `rejected` upload (and its blobs) after this long. */
export const STALE_REJECTED_UPLOAD_AGE_MS = 24 * 60 * MILLISECONDS_PER_MINUTE;

/**
 * A user may have this many uploads waiting for their bytes at once. One that
 * `complete` found no blob for no longer waits.
 */
export const MAX_PENDING_UPLOADS_PER_USER = 20;

/**
 * How long a file of a deleted message or project waits in the deletion queue
 * before it is looked at: long enough for an edited message to be sent again
 * with the same attachment.
 */
export const BLOB_DELETION_DELAY_MS = 60 * 60 * 1000;
