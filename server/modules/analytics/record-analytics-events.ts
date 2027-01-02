import { isAppEventName } from "@/core/analytics/events";
import type { ClientPlatform } from "@/server/env";
import {
  JOURNAL_MAX_APP_EVENT_AGE_MS,
  JOURNAL_MAX_EVENT_AGE_MS,
} from "@/server/modules/analytics/journal-config";
import { parseJournalEvent } from "@/server/modules/analytics/parse-journal-event";
import {
  insertAnalyticsEvents,
  type NewAnalyticsEvent,
} from "@/server/modules/analytics/queries/insert-analytics-events";

export type JournalBatch = {
  /** The browser's clock when it sent the batch, in epoch milliseconds. */
  sentAt: number;
  events: readonly unknown[];
};

export type JournalOrigin = {
  anonymousId: string | null;
  /** From the session only, never from the request body. */
  userId: string | null;
  country: string | null;
  receivedAt: Date;
  /** From the request's headers, never from the body; null for the website. */
  app: { platform: ClientPlatform; version: string | null } | null;
};

/**
 * The server's receive time minus how long the event waited in the browser,
 * so that order survives a wrong client clock.
 */
const toCreatedAt = (
  receivedAt: Date,
  sentAt: number,
  occurredAt: number,
  maxAgeMs: number
): Date => {
  const age = Math.min(Math.max(sentAt - occurredAt, 0), maxAgeMs);

  return new Date(receivedAt.getTime() - age);
};

/**
 * The rows of a batch; events the catalogue refuses are counted and dropped,
 * and so are the app's events from the website and the website's from the app.
 */
export const toAnalyticsEventRows = (
  { sentAt, events }: JournalBatch,
  { anonymousId, userId, country, receivedAt, app }: JournalOrigin
): { rows: NewAnalyticsEvent[]; droppedCount: number } => {
  const parsedEvents = events
    .map(parseJournalEvent)
    .filter((event) => event !== null)
    .filter(({ name }) => isAppEventName(name) === (app !== null));
  const maxAgeMs = app
    ? JOURNAL_MAX_APP_EVENT_AGE_MS
    : JOURNAL_MAX_EVENT_AGE_MS;
  const rows = parsedEvents.map(
    ({ id, name, props, context, path, sessionId, occurredAt }) => ({
      id,
      name,
      anonymousId,
      userId,
      sessionId,
      path,
      props,
      context: { ...context, country, ...(app && { app }) },
      createdAt: toCreatedAt(receivedAt, sentAt, occurredAt, maxAgeMs),
    })
  );

  return { rows, droppedCount: events.length - rows.length };
};

/** Stores a batch. Never throws: analytics has nobody to report a failure to. */
export const recordAnalyticsEvents = async (
  batch: JournalBatch,
  origin: JournalOrigin
): Promise<void> => {
  const { rows, droppedCount } = toAnalyticsEventRows(batch, origin);

  if (droppedCount > 0) {
    console.warn(
      `[journal] dropped ${droppedCount} of ${batch.events.length} events`
    );
  }
  if (rows.length === 0) {
    return;
  }

  try {
    await insertAnalyticsEvents(rows);
  } catch (error) {
    console.error(`[journal] could not store ${rows.length} events:`, error);
  }
};
