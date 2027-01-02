/** One `POST /api/v1/journal` carries at most this many events and bytes. */
export const JOURNAL_MAX_EVENTS = 20;
export const JOURNAL_MAX_BYTES = 16 * 1024;

/** How far back `sentAt - occurredAt` may move an event's time. */
export const JOURNAL_MAX_EVENT_AGE_MS = 60_000;

/** The mobile app keeps events while there is no network. */
export const JOURNAL_MAX_APP_EVENT_AGE_MS = 24 * 60 * 60 * 1000;

export const ANALYTICS_RETENTION_MONTHS = 12;

/** More rows than this in 24 hours is not the site's traffic: alert. */
export const ANALYTICS_DAILY_ALERT_THRESHOLD = 200_000;
