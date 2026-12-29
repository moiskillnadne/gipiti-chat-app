import { JOURNAL_MAX_EVENT_AGE_MS } from "@/server/modules/analytics/journal-config";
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
};

/**
 * The server's receive time minus how long the event waited in the browser,
 * so that order survives a wrong client clock.
 */
const toCreatedAt = (
  receivedAt: Date,
  sentAt: number,
  occurredAt: number
): Date => {
  const age = Math.min(
    Math.max(sentAt - occurredAt, 0),
    JOURNAL_MAX_EVENT_AGE_MS
  );

  return new Date(receivedAt.getTime() - age);
};

/** The rows of a batch; events the catalogue refuses are counted and dropped. */
export const toAnalyticsEventRows = (
  { sentAt, events }: JournalBatch,
  { anonymousId, userId, country, receivedAt }: JournalOrigin
): { rows: NewAnalyticsEvent[]; droppedCount: number } => {
  const parsedEvents = events
    .map(parseJournalEvent)
    .filter((event) => event !== null);
  const rows = parsedEvents.map(
    ({ id, name, props, context, path, sessionId, occurredAt }) => ({
      id,
      name,
      anonymousId,
      userId,
      sessionId,
      path,
      props,
      context: { ...context, country },
      createdAt: toCreatedAt(receivedAt, sentAt, occurredAt),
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
