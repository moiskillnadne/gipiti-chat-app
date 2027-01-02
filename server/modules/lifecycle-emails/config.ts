/**
 * Letters 1-5 per UTC day, the day Resend counts its quota in: the rest of it
 * is left to codes and service letters.
 */
export const DAILY_LETTER_LIMIT = 50;
/** Letters 2-5 stop here, so that there is room left for welcomes. */
export const DAILY_TIP_LIMIT = 35;
export const MAX_ATTEMPTS = 5;
const MINUTE_MS = 60 * 1000;
/**
 * The wait after the 1st, 2nd, 3rd and 4th call with no clear result, so that
 * an outage does not use the attempts up. Together well inside the 24 hours.
 */
export const RETRY_DELAYS_MS = [10, 30, 120, 360].map(
  (minutes) => minutes * MINUTE_MS
);
/** Runs start a little early or late. */
export const RETRY_DELAY_SLACK_MS = MINUTE_MS;
/** This many calls in a row with no answer or a 5xx stop the run. */
export const OUTAGE_FAILURES_TO_STOP = 3;
/** Resend keeps an idempotency key for 24 hours; the margin covers one call. */
export const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000 - 60 * 1000;
/** Resend allows 10 requests a second per team: we stay below half. */
export const SEND_INTERVAL_MS = 250;
/** No letter is chosen after this, so that the chosen ones still have time. */
export const CHOICE_DEADLINE_MS = 150_000;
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
