import { useTranslations } from "@/lib/i18n/translate";
import { formatArgumentValue } from "./format-argument-value";

/**
 * Arguments with a name of ours, in the order they are shown. Any other comes
 * after them, as the service names it.
 */
const LABEL_KEYS = {
  issue: "issue",
  issues: "issues",
  project: "project",
  target: "target",
  eventId: "event",
  threadId: "thread",
  messageId: "message",
  draftId: "draft",
  to: "to",
  cc: "cc",
  bcc: "bcc",
  subject: "subject",
  title: "title",
  summary: "title",
  name: "title",
  team: "team",
  state: "state",
  parent: "parent",
  labels: "labels",
  estimate: "estimate",
  calendarId: "calendar",
  start: "start",
  startTime: "start",
  end: "end",
  endTime: "end",
  timeZone: "timeZone",
  allDay: "allDay",
  recurrence: "recurrence",
  attendees: "attendees",
  attendeeEmails: "attendees",
  priority: "priority",
  assignee: "assignee",
  dueDate: "dueDate",
  location: "location",
  addGoogleMeetUrl: "meet",
  body: "body",
  htmlBody: "body",
  description: "description",
} as const;

const FIELD_ORDER = Object.keys(LABEL_KEYS);

/** The database does not keep the order of the arguments. */
const positionOf = (name: string): number => {
  const position = FIELD_ORDER.indexOf(name);

  return position === -1 ? FIELD_ORDER.length : position;
};

/**
 * Everything the change would send, drawn from the stored arguments and never
 * from the model's words. Plain text: no markup, links or pictures.
 */
export const ActionArguments = ({
  values,
  labels = {},
}: {
  values: Record<string, unknown>;
  /** Names of what ids in the values point at. */
  labels?: Record<string, string>;
}) => {
  const t = useTranslations("integrations.action.fields");
  const tValues = useTranslations("integrations.action.values");
  const tTypes = useTranslations("integrations.action.entityTypes");
  const texts = {
    empty: tValues("empty"),
    entityTypes: {
      Issue: tTypes("Issue"),
      Project: tTypes("Project"),
      Document: tTypes("Document"),
      Comment: tTypes("Comment"),
    },
  };
  const entries = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => positionOf(left) - positionOf(right));

  return (
    <dl className="flex max-h-80 flex-col gap-2.5 overflow-y-auto text-[13px]">
      {entries.map(([name, value]) => (
        <div
          className="grid gap-0.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3"
          key={name}
        >
          <dt className="text-ink-3 [overflow-wrap:anywhere]">
            {Object.hasOwn(LABEL_KEYS, name)
              ? t(LABEL_KEYS[name as keyof typeof LABEL_KEYS])
              : name}
          </dt>
          <dd className="whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
            {formatArgumentValue(value, labels, texts)}
          </dd>
        </div>
      ))}
    </dl>
  );
};
