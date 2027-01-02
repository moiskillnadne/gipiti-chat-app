/** Letters 1-5 per Moscow day: the rest of Resend's quota is left to codes. */
export const DAILY_LETTER_LIMIT = 50;
export const MAX_ATTEMPTS = 5;
/** Resend keeps an idempotency key for 24 hours; the margin covers one call. */
export const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000 - 60 * 1000;
/** Resend allows 10 requests a second per team: we stay below half. */
export const SEND_INTERVAL_MS = 250;
/** Nothing starts after this; the route's `maxDuration` is 300 s. */
export const RUN_DEADLINE_MS = 200_000;
export const UNDECIDED_BATCH_SIZE = 200;
export const PENDING_WELCOME_BATCH_SIZE = 500;
/** This many refusals of the letter itself in a row stop the run. */
export const PERMANENT_FAILURES_TO_STOP = 3;

/** Letters 2-5 are chosen by the runs that start in this Moscow hour. */
export const TIPS_HOUR = 11;
/** Their retries go on until this Moscow hour of the same day. */
export const TIPS_RETRY_END_HOUR = 20;
