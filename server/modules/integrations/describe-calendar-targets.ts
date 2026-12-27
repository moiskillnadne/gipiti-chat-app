import type { CallToolResult } from "@ai-sdk/mcp";
import { z } from "zod/v4";
import {
  cleanLabel,
  isRecord,
  parseJson,
  type TargetDescriber,
  textsOf,
} from "@/server/modules/integrations/describe-targets";

/**
 * Calendar's changes name an event by id only, so the user would approve a
 * deletion without seeing of what. The server reads the event first.
 */

const READ_TOOL_NAME = "get_event";
const MAX_ID_CHARS = 1024;
const UNTITLED = "Без названия";
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;
/** The wall-clock part of a time and the offset it is written with. */
const DATE_TIME_PATTERN =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const eventSchema = z.object({
  id: z.string(),
  summary: z.string().nullish(),
  /** The rules of a series: this is its master. */
  recurrence: z.array(z.unknown()).nullish(),
  /** The series this one meeting belongs to. */
  recurringEventId: z.string().nullish(),
  start: z
    .object({
      date: z.string().nullish(),
      dateTime: z.string().nullish(),
      timeZone: z.string().nullish(),
    })
    .nullish(),
});

type CalendarEvent = z.infer<typeof eventSchema>;

const formatInZone = (
  date: Date,
  timeZone: string,
  hasTime: boolean
): string => {
  const parts = new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(hasTime
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : {}),
  }).formatToParts(date);
  const partOf = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const day = `${partOf("day")} ${partOf("month")} ${partOf("year")}`;

  return hasTime ? `${day}, ${partOf("hour")}:${partOf("minute")}` : day;
};

/** When it starts, in the event's own zone; empty when that cannot be told. */
const formatStart = (start: CalendarEvent["start"]): string => {
  try {
    if (start?.date) {
      return formatInZone(new Date(`${start.date}T00:00:00Z`), "UTC", false);
    }
    const written = DATE_TIME_PATTERN.exec(start?.dateTime ?? "");
    if (!written) {
      return "";
    }
    const [dateTime, wallClock, offset] = written;
    if (start?.timeZone) {
      const inZone = formatInZone(new Date(dateTime), start.timeZone, true);

      return `${inZone} (${start.timeZone})`;
    }
    // No zone named: the time as written, with its offset.
    const asWritten = formatInZone(new Date(`${wallClock}Z`), "UTC", true);

    return `${asWritten} (UTC${offset === "Z" ? "" : offset})`;
  } catch {
    // A date or a zone that is not one.
    return "";
  }
};

/** What a change to it reaches, when it belongs to a series. */
const describeSeries = ({
  recurrence,
  recurringEventId,
}: CalendarEvent): string => {
  if (recurrence?.length) {
    return "повторяющееся, вся серия";
  }

  return recurringEventId ? "одна встреча из серии" : "";
};

/** "Title · 30 декабря 2026, 23:00 (Europe/Moscow)", for the event that was asked about only. */
export const readEventLabel = (
  answer: CallToolResult,
  eventId: string
): string => {
  if ("isError" in answer && answer.isError === true) {
    return "";
  }
  const candidates: unknown[] = [
    "structuredContent" in answer ? answer.structuredContent : undefined,
    ...textsOf(answer).map(parseJson),
  ];
  for (const candidate of candidates) {
    const event = eventSchema.safeParse(candidate).data;
    if (event?.id === eventId) {
      const title = cleanLabel(event.summary ?? "");
      const start = formatStart(event.start);

      return [
        LETTER_OR_DIGIT_PATTERN.test(title) ? title : UNTITLED,
        start,
        describeSeries(event),
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  return "";
};

export const describeCalendarTargets: TargetDescriber = async ({
  toolArguments,
  tools,
  read,
}) => {
  const { eventId, calendarId } = isRecord(toolArguments) ? toolArguments : {};
  const canRead = tools.some(
    ({ name, isWrite }) => name === READ_TOOL_NAME && !isWrite
  );
  if (
    typeof eventId !== "string" ||
    eventId === "" ||
    eventId.length > MAX_ID_CHARS ||
    !canRead
  ) {
    return {};
  }
  const answer = await read(READ_TOOL_NAME, {
    eventId,
    ...(typeof calendarId === "string" ? { calendarId } : {}),
  });
  const label = readEventLabel(answer, eventId);
  if (!label) {
    console.warn("[integrations] targets left without a name", {
      asked: 1,
      named: 0,
    });

    return {};
  }

  return { [eventId]: label };
};
