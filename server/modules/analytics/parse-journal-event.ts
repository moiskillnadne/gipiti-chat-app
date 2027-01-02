import { z } from "zod/v4";

import {
  type AnalyticsEventName,
  analyticsEventSchemas,
} from "@/core/analytics/events";
import { maskInviteCode } from "@/core/analytics/mask-invite-code";

const MAX_PATH_LENGTH = 512;
const MAX_FLAGS = 50;
const QUERY_OR_FRAGMENT_START = /[?#]/;
const HOST_PATTERN = /^[\p{L}\p{N}.-]+(?::\d{1,5})?$/u;

const key = z.string().max(64);
const nullableText = (maxLength: number) =>
  z.string().max(maxLength).nullable().catch(null);
// UTM values are the only text from a query string that is stored.
const utmValue = z
  .string()
  .max(255)
  .refine((value) => !value.includes("@"))
  .nullable()
  .catch(null);

/** Paths lose their query string, fragment and invite code. */
const toStoredPath = (path: string): string | null => {
  const [bare = ""] = path.split(QUERY_OR_FRAGMENT_START);

  return bare.startsWith("/")
    ? maskInviteCode(bare).slice(0, MAX_PATH_LENGTH)
    : null;
};

const storedPath = z.string().transform(toStoredPath).nullable().catch(null);

const boundedRecord = <Value extends z.ZodType>(value: Value) =>
  z
    .record(key, value)
    .refine((record) => Object.keys(record).length <= MAX_FLAGS)
    .catch({});

// A field that does not fit is emptied, never a reason to drop the event: the
// context is extra, and an old tab may send an older shape.
const contextSchema = z
  .object({
    flags: boundedRecord(z.boolean()),
    experiments: boundedRecord(z.string().max(64)),
    buildId: nullableText(64),
    viewport: z.enum(["mobile", "desktop"]).nullable().catch(null),
    utm: z
      .object({
        source: utmValue,
        medium: utmValue,
        campaign: utmValue,
      })
      .nullable()
      .catch(null),
    referrerHost: z
      .string()
      .max(253)
      .regex(HOST_PATTERN)
      .nullable()
      .catch(null),
    entryPath: storedPath,
    sequence: z.number().int().nonnegative().nullable().catch(null),
  })
  .catch({
    flags: {},
    experiments: {},
    buildId: null,
    viewport: null,
    utm: null,
    referrerHost: null,
    entryPath: null,
    sequence: null,
  });

const envelopeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  props: z.unknown().optional(),
  context: contextSchema,
  path: storedPath,
  sessionId: z.uuid().nullable().catch(null),
  occurredAt: z.number().finite(),
});

export type JournalEvent = {
  id: string;
  name: AnalyticsEventName;
  props: Record<string, unknown>;
  context: z.infer<typeof contextSchema>;
  path: string | null;
  sessionId: string | null;
  occurredAt: number;
};

const isEventName = (name: string): name is AnalyticsEventName =>
  Object.hasOwn(analyticsEventSchemas, name);

/**
 * Postgres refuses a NUL character and a lone surrogate in `jsonb`, and one
 * such string would fail the insert of the whole batch.
 */
const toStorableText = (text: string): string =>
  text.replaceAll("\u0000", "").toWellFormed();

const toStorable = (value: unknown): unknown => {
  if (typeof value === "string") {
    return toStorableText(value);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [
      toStorableText(name),
      toStorable(entry),
    ])
  );
};

/**
 * One event of a journal request, checked against the catalogue; null for an
 * unknown name, props that fail their schema or a broken envelope.
 */
export const parseJournalEvent = (candidate: unknown): JournalEvent | null => {
  const envelope = envelopeSchema.safeParse(candidate);
  if (!(envelope.success && isEventName(envelope.data.name))) {
    return null;
  }

  const { name } = envelope.data;
  const props = analyticsEventSchemas[name].safeParse(envelope.data.props);
  if (!props.success) {
    return null;
  }

  return {
    ...envelope.data,
    name,
    props: toStorable(props.data) as JournalEvent["props"],
    context: toStorable(envelope.data.context) as JournalEvent["context"],
    path: envelope.data.path && toStorableText(envelope.data.path),
  };
};
